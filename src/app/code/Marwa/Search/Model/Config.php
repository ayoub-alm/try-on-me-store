<?php
declare(strict_types=1);

namespace Marwa\Search\Model;

use Magento\Framework\App\Config\ScopeConfigInterface;
use Magento\Store\Model\ScopeInterface;

/**
 * Stores > Configuration > Catalog > Search Overlay.
 */
class Config
{
    private const PATH = 'marwa_search/general/';

    public function __construct(private readonly ScopeConfigInterface $scopeConfig)
    {
    }

    public function isEnabled(): bool
    {
        return $this->scopeConfig->isSetFlag(self::PATH . 'enabled', ScopeInterface::SCOPE_STORE);
    }

    /**
     * @return string[]
     */
    public function getPopularTerms(): array
    {
        $raw = (string)$this->scopeConfig->getValue(self::PATH . 'popular_terms', ScopeInterface::SCOPE_STORE);
        return array_values(array_unique(array_filter(array_map('trim', preg_split('/[,\n]+/', $raw) ?: []))));
    }

    public function getRecommendedCategory(): string
    {
        return (string)$this->scopeConfig->getValue(self::PATH . 'recommended_category', ScopeInterface::SCOPE_STORE);
    }

    public function getLimit(): int
    {
        $limit = (int)$this->scopeConfig->getValue(self::PATH . 'limit', ScopeInterface::SCOPE_STORE);
        return max(1, min(48, $limit ?: 12));
    }
}
