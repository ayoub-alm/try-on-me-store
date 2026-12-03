<?php
declare(strict_types=1);

namespace Marwa\VirtualTryOn\Controller\Cart;

use Magento\Catalog\Api\ProductRepositoryInterface;
use Magento\Catalog\Helper\Image as ImageHelper;
use Magento\Catalog\Model\Product;
use Magento\Catalog\Model\Product\Attribute\Source\Status;
use Magento\Catalog\Model\Product\Type as ProductType;
use Magento\Checkout\Model\Cart;
use Magento\Framework\App\Action\HttpPostActionInterface;
use Magento\Framework\App\RequestInterface;
use Magento\Framework\Controller\Result\Json as JsonResult;
use Magento\Framework\Controller\Result\JsonFactory;
use Magento\Framework\Data\Form\FormKey\Validator as FormKeyValidator;
use Magento\Framework\Exception\LocalizedException;
use Magento\Framework\Exception\NoSuchEntityException;
use Magento\Framework\UrlInterface;
use Magento\Store\Model\StoreManagerInterface;
use Psr\Log\LoggerInterface;

/**
 * POST virtualtryon/cart/add
 *
 * Adds the item shown in the fitting room to the shopper's cart.
 * Request (form data): sku, product_id (fallback when no SKU), form_key.
 * The form key is checked here because Magento skips its CSRF check for AJAX requests,
 * the same way the core checkout/cart/add controller does.
 * The SKU is preferred because items saved in the browser can outlive a catalog re-import.
 *
 * Answer: {"success": bool, "message": string, "cart_url"?: string, "redirect"?: string,
 *          "item"?: {"id","name","image","sku"}}
 */
class Add implements HttpPostActionInterface
{
    public function __construct(
        private readonly RequestInterface $request,
        private readonly JsonFactory $jsonFactory,
        private readonly ProductRepositoryInterface $productRepository,
        private readonly StoreManagerInterface $storeManager,
        private readonly Cart $cart,
        private readonly FormKeyValidator $formKeyValidator,
        private readonly ImageHelper $imageHelper,
        private readonly UrlInterface $urlBuilder,
        private readonly LoggerInterface $logger
    ) {
    }

    public function execute(): JsonResult
    {
        if (!$this->formKeyValidator->validate($this->request)) {
            return $this->answer(false, (string)__('Votre session a expiré. Rechargez la page et réessayez.'));
        }

        $product = $this->findProduct();
        if (!$product
            || (int)$product->getStatus() !== Status::STATUS_ENABLED
            || !in_array((int)$this->storeManager->getWebsite()->getId(), array_map('intval', $product->getWebsiteIds()), true)
        ) {
            return $this->answer(false, (string)__('Cet article n\'est plus disponible.'));
        }

        // Items that need a choice (size, colour, bundle parts...) go to their product page.
        $simpleTypes = [ProductType::TYPE_SIMPLE, ProductType::TYPE_VIRTUAL];
        if (!in_array($product->getTypeId(), $simpleTypes, true)
            || $product->getTypeInstance()->hasRequiredOptions($product)
        ) {
            return $this->answer(false, (string)__('Choisissez vos options pour cet article.'), [
                'redirect' => $product->getProductUrl(),
            ]);
        }

        try {
            $this->cart->addProduct($product, ['qty' => 1]);
            $this->cart->save();
        } catch (LocalizedException $e) {
            return $this->answer(false, $e->getMessage(), ['item' => $this->itemPayload($product)]);
        } catch (\Throwable $e) {
            $this->logger->error('Marwa_VirtualTryOn add to cart failed: ' . $e->getMessage(), ['exception' => $e]);
            return $this->answer(false, (string)__('Impossible d\'ajouter cet article au panier.'));
        }

        return $this->answer(true, (string)__('%1 a été ajouté à votre panier.', $product->getName()), [
            'cart_url' => $this->urlBuilder->getUrl('checkout/cart'),
            'item' => $this->itemPayload($product),
        ]);
    }

    private function findProduct(): ?Product
    {
        $storeId = (int)$this->storeManager->getStore()->getId();
        $sku = trim((string)$this->request->getParam('sku'));
        $id = (int)$this->request->getParam('product_id');

        try {
            if ($sku !== '') {
                /** @var Product $product */
                $product = $this->productRepository->get($sku, false, $storeId);
                return $product;
            }
            if ($id > 0) {
                /** @var Product $product */
                $product = $this->productRepository->getById($id, false, $storeId);
                return $product;
            }
        } catch (NoSuchEntityException $e) {
            return null;
        }
        return null;
    }

    /**
     * Fresh product data, so the fitting room can repair an outdated saved item.
     */
    private function itemPayload(Product $product): array
    {
        return [
            'id' => (int)$product->getId(),
            'name' => (string)$product->getName(),
            'image' => $this->imageHelper->init($product, 'product_thumbnail_image')->getUrl(),
            'sku' => (string)$product->getSku(),
        ];
    }

    private function answer(bool $success, string $message, array $extra = []): JsonResult
    {
        return $this->jsonFactory->create()->setData(['success' => $success, 'message' => $message] + $extra);
    }
}
