<?php
declare(strict_types=1);

namespace Marwa\ProductFamily\Block;

use Magento\Catalog\Api\CategoryRepositoryInterface;
use Magento\Catalog\Block\Product\AbstractProduct;
use Magento\Catalog\Block\Product\Context;
use Magento\Catalog\Model\Category;
use Magento\Catalog\Model\Product;
use Magento\Catalog\Model\Product\Attribute\Source\Status;
use Magento\Catalog\Model\Product\Visibility;
use Magento\Catalog\Model\ResourceModel\Product\Collection;
use Magento\Catalog\Model\ResourceModel\Product\CollectionFactory;
use Magento\Framework\DataObject\IdentityInterface;
use Magento\Framework\Exception\NoSuchEntityException;

/**
 * "De la même famille": products from the current product's most specific category,
 * shown under the product page as an editorial feed.
 */
class Family extends AbstractProduct implements IdentityInterface
{
    private const DEFAULT_LIMIT = 12;

    /** @var Category|false|null null = not resolved yet, false = none */
    private $category = null;

    private ?Collection $items = null;

    public function __construct(
        Context $context,
        private readonly CollectionFactory $collectionFactory,
        private readonly CategoryRepositoryInterface $categoryRepository,
        private readonly Visibility $visibility,
        array $data = []
    ) {
        parent::__construct($context, $data);
    }

    /**
     * Category the shopper came from when it holds the product, otherwise the product's deepest active category.
     */
    public function getFamilyCategory(): ?Category
    {
        if ($this->category !== null) {
            return $this->category ?: null;
        }
        $this->category = false;
        $product = $this->getProduct();
        if (!$product instanceof Product) {
            return null;
        }
        $storeId = (int)$this->_storeManager->getStore()->getId();
        $best = null;
        foreach (array_map('intval', $product->getCategoryIds()) as $categoryId) {
            try {
                /** @var Category $category */
                $category = $this->categoryRepository->get($categoryId, $storeId);
            } catch (NoSuchEntityException $e) {
                continue;
            }
            if (!$category->getIsActive() || (int)$category->getLevel() < 2) {
                continue;
            }
            if ($best === null || (int)$category->getLevel() > (int)$best->getLevel()) {
                $best = $category;
            }
        }
        $current = $this->_coreRegistry->registry('current_category');
        if ($current instanceof Category && $best !== null
            && in_array((int)$current->getId(), array_map('intval', $product->getCategoryIds()), true)
            && (int)$current->getLevel() >= (int)$best->getLevel()
        ) {
            $best = $current;
        }
        $this->category = $best ?: false;
        return $best;
    }

    public function getItems(): Collection
    {
        if ($this->items !== null) {
            return $this->items;
        }
        $collection = $this->collectionFactory->create();
        $category = $this->getFamilyCategory();
        $product = $this->getProduct();
        if (!$category || !$product) {
            $collection->addFieldToFilter('entity_id', 0);
            return $this->items = $collection;
        }
        $collection->addAttributeToSelect(['name', 'small_image', 'thumbnail', 'url_key', 'special_price', 'special_from_date', 'special_to_date'])
            ->addStoreFilter()
            ->addCategoriesFilter(['in' => [(int)$category->getId()]])
            ->setVisibility($this->visibility->getVisibleInCatalogIds())
            ->addAttributeToFilter('status', Status::STATUS_ENABLED)
            ->addAttributeToFilter('entity_id', ['neq' => (int)$product->getId()])
            ->addMinimalPrice()
            ->addFinalPrice()
            ->addTaxPercents()
            ->addUrlRewrite((int)$category->getId())
            ->setPageSize($this->getLimit())
            ->setCurPage(1);
        $collection->getSelect()->orderRand();
        return $this->items = $collection;
    }

    public function getLimit(): int
    {
        $limit = (int)$this->getData('limit');
        return $limit > 0 ? $limit : self::DEFAULT_LIMIT;
    }

    public function getIdentities(): array
    {
        $identities = [];
        if ($category = $this->getFamilyCategory()) {
            $identities[] = Category::CACHE_TAG . '_' . $category->getId();
        }
        foreach ($this->getItems() as $item) {
            foreach ($item->getIdentities() as $identity) {
                $identities[] = $identity;
            }
        }
        return array_values(array_unique($identities));
    }
}
