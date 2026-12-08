<?php
declare(strict_types=1);

namespace Marwa\Storefront\Controller\Bridge;

use Magento\Framework\App\Action\HttpGetActionInterface;
use Magento\Framework\Controller\Result\Json as JsonResult;
use Magento\Framework\Controller\Result\JsonFactory;
use Magento\Framework\Exception\NotFoundException;
use Marwa\Storefront\Model\Bridge;
use Marwa\Storefront\Model\Shell;

/**
 * GET storefront/bridge/index
 *
 * Ids that the V2 storefront needs to add a product to the Magento cart and to read the cart back
 * (see Model\Bridge). Nothing here depends on the shopper, so the browser may keep the answer a few minutes.
 */
class Index implements HttpGetActionInterface
{
    private const BROWSER_SECONDS = 300;

    public function __construct(
        private readonly JsonFactory $jsonFactory,
        private readonly Bridge $bridge,
        private readonly Shell $shell
    ) {
    }

    public function execute(): JsonResult
    {
        if (!$this->shell->isAvailable()) {
            throw new NotFoundException(__('Page not found.'));
        }
        $result = $this->jsonFactory->create();
        $result->setHeader('Cache-Control', 'private, max-age=' . self::BROWSER_SECONDS, true);
        $result->setHeader('Pragma', 'cache', true);
        return $result->setData($this->bridge->data());
    }
}
