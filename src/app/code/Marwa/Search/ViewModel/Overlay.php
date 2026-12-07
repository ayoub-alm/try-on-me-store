<?php
declare(strict_types=1);

namespace Marwa\Search\ViewModel;

use Magento\Framework\Serialize\Serializer\Json;
use Magento\Framework\UrlInterface;
use Magento\Framework\View\Element\Block\ArgumentInterface;
use Magento\Search\Helper\Data as SearchHelper;
use Marwa\Search\Model\Config;

class Overlay implements ArgumentInterface
{
    public function __construct(
        private readonly Config $config,
        private readonly UrlInterface $url,
        private readonly SearchHelper $searchHelper,
        private readonly Json $json
    ) {
    }

    public function isEnabled(): bool
    {
        return $this->config->isEnabled();
    }

    /**
     * @return string[]
     */
    public function getPopularTerms(): array
    {
        return $this->config->getPopularTerms();
    }

    public function getResultUrl(): string
    {
        return $this->searchHelper->getResultUrl();
    }

    public function getTermUrl(string $term): string
    {
        return $this->url->getUrl('catalogsearch/result', ['_query' => ['q' => $term]]);
    }

    public function getMaxQueryLength(): int
    {
        return (int)$this->searchHelper->getMaxQueryLength() ?: 128;
    }

    public function getJsConfig(): string
    {
        return $this->json->serialize([
            'suggestUrl' => $this->url->getUrl('marwasearch/ajax/suggest'),
            'resultUrl' => $this->getResultUrl(),
            'minLength' => 2,
            'labels' => [
                'recommended' => (string)__('Produits recommandés'),
                'results' => (string)__('Résultats pour « %1 »'),
                'all' => (string)__('Voir tous les résultats (%1)'),
                'empty' => (string)__('Aucun résultat pour « %1 ».'),
                'emptyHint' => (string)__('Vérifiez l\'orthographe ou essayez une de nos recherches populaires.'),
                'remove' => (string)__('Supprimer « %1 »'),
                'tryOn' => (string)__('Try-On'),
                'tryOnLabel' => (string)__('Essayer %1 en cabine virtuelle'),
                'error' => (string)__('La recherche est momentanément indisponible.'),
            ],
        ]);
    }
}
