<?php
declare(strict_types=1);

namespace Marwa\Search\Controller\Ajax;

use Magento\Framework\App\Action\HttpGetActionInterface;
use Magento\Framework\App\RequestInterface;
use Magento\Framework\Controller\Result\Json;
use Magento\Framework\Controller\Result\JsonFactory;
use Marwa\Search\Model\Config;
use Marwa\Search\Model\Suggest as SuggestModel;

/**
 * GET /marwasearch/ajax/suggest?q=robe  -> product cards + category suggestions for the overlay.
 * GET /marwasearch/ajax/suggest          -> "Produits recommandés" (nothing typed yet).
 */
class Suggest implements HttpGetActionInterface
{
    private const MAX_QUERY_LENGTH = 128;

    public function __construct(
        private readonly RequestInterface $request,
        private readonly JsonFactory $jsonFactory,
        private readonly SuggestModel $suggest,
        private readonly Config $config
    ) {
    }

    public function execute(): Json
    {
        $result = $this->jsonFactory->create();
        if (!$this->config->isEnabled()) {
            return $result->setHttpResponseCode(404)->setData(['error' => 'disabled']);
        }
        $query = trim(preg_replace('/\s+/u', ' ', (string)$this->request->getParam('q', '')) ?? '');
        $query = mb_substr($query, 0, self::MAX_QUERY_LENGTH);

        $data = $query === ''
            ? ['mode' => 'recommended'] + $this->suggest->recommended()
            : ['mode' => 'search'] + $this->suggest->search($query);

        $result->setHeader('Cache-Control', 'private, max-age=60', true);
        return $result->setData($data);
    }
}
