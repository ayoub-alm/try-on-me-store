<?php
declare(strict_types=1);

namespace Marwa\Storefront\Plugin;

use Magento\Framework\App\ActionInterface;
use Magento\Framework\App\RequestInterface;
use Magento\Framework\Controller\Result\RawFactory;
use Marwa\Storefront\Model\Shell;

/**
 * Answers the home, category, product, search, cart and "not found" requests with the V2 storefront page.
 *
 * The controller is left untouched (and runs as before) whenever Shell::route() gives no route: storefront
 * switched off in the configuration, or a category / product that the V2 catalogue does not hold.
 */
class ServePage
{
    public function __construct(
        private readonly Shell $shell,
        private readonly RequestInterface $request,
        private readonly RawFactory $rawFactory
    ) {
    }

    /**
     * @param ActionInterface $subject
     * @param callable $proceed
     * @param mixed ...$arguments
     * @return mixed
     */
    public function aroundExecute(ActionInterface $subject, callable $proceed, ...$arguments)
    {
        $route = $this->shell->route($this->request);
        if ($route === null) {
            return $proceed(...$arguments);
        }
        $result = $this->rawFactory->create();
        $result->setHeader('Content-Type', 'text/html; charset=UTF-8', true);
        if ($route === Shell::ROUTE_NOT_FOUND) {
            $result->setHttpResponseCode(404);
        }
        return $result->setContents($this->shell->html($route));
    }
}
