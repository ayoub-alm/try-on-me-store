<?php
declare(strict_types=1);

namespace Marwa\Search\Model;

use Magento\Catalog\Helper\Image as ImageHelper;
use Magento\Catalog\Model\Category;
use Magento\Catalog\Model\Product;
use Magento\Catalog\Model\Product\Attribute\Source\Status;
use Magento\Catalog\Model\Product\Visibility;
use Magento\Catalog\Model\ResourceModel\Category\CollectionFactory as CategoryCollectionFactory;
use Magento\Catalog\Model\ResourceModel\Product\Collection;
use Magento\Catalog\Model\ResourceModel\Product\CollectionFactory;
use Magento\Framework\Api\FilterBuilder;
use Magento\Framework\Api\Search\SearchCriteriaBuilder;
use Magento\Framework\App\CacheInterface;
use Magento\Framework\Pricing\PriceCurrencyInterface;
use Magento\Framework\Serialize\SerializerInterface;
use Magento\Framework\UrlInterface;
use Magento\Search\Api\SearchInterface;
use Magento\Store\Model\StoreManagerInterface;
use Marwa\VirtualTryOn\ViewModel\Config as TryOnConfig;
use Psr\Log\LoggerInterface;

/**
 * Data for the search overlay: product cards for a query (OpenSearch relevance, completed by a
 * name match so that a word being typed - "manto", "rob" - already finds products), category
 * suggestions, and the "Produits recommandés" shown before typing.
 */
class Suggest
{
    private const COUNT_CAP = 1000;

    private const CACHE_TAG = 'MARWA_SEARCH';
    private const CACHE_LIFETIME = 900;

    public function __construct(
        private readonly SearchInterface $search,
        private readonly SearchCriteriaBuilder $searchCriteriaBuilder,
        private readonly FilterBuilder $filterBuilder,
        private readonly CollectionFactory $collectionFactory,
        private readonly CategoryCollectionFactory $categoryCollectionFactory,
        private readonly Visibility $visibility,
        private readonly ImageHelper $imageHelper,
        private readonly PriceCurrencyInterface $priceCurrency,
        private readonly StoreManagerInterface $storeManager,
        private readonly UrlInterface $url,
        private readonly CacheInterface $cache,
        private readonly SerializerInterface $serializer,
        private readonly TryOnConfig $tryOnConfig,
        private readonly Config $config,
        private readonly LoggerInterface $logger
    ) {
    }

    /**
     * @return array{query: string, total: int, products: array, suggestions: array, resultsUrl: string}
     */
    public function search(string $query): array
    {
        $limit = $this->config->getLimit();
        $ids = [];
        $total = 0;
        try {
            $this->searchCriteriaBuilder->addFilter(
                $this->filterBuilder->setField('search_term')->setValue($query)->create()
            );
            $this->searchCriteriaBuilder->addFilter(
                $this->filterBuilder->setField('visibility')->setValue($this->visibility->getVisibleInSearchIds())->create()
            );
            $criteria = $this->searchCriteriaBuilder->create();
            $criteria->setRequestName('quick_search_container');
            // Same shape as the fulltext collection; without it OpenSearch rejects the sort ("order" null).
            $criteria->setSortOrders(['relevance' => 'DESC']);
            // The engine's total count is capped at the page size, so fetch ids only (cheap) to count
            // matches like the results page does, and keep the best $limit for the cards.
            $criteria->setPageSize(self::COUNT_CAP);
            $criteria->setCurrentPage(0);
            $result = $this->search->search($criteria);
            foreach ($result->getItems() as $document) {
                $ids[] = (int)$document->getId();
            }
            $total = max((int)$result->getTotalCount(), count($ids));
            $ids = array_slice($ids, 0, $limit);
        } catch (\Throwable $e) {
            $this->logger->warning('Marwa_Search: search engine query failed: ' . $e->getMessage());
        }

        $products = $this->loadCards($ids);
        if (count($products) < $limit && mb_strlen($query) >= 2) {
            $extra = $this->nameMatches($query, $limit - count($products), $ids);
            $products = array_merge($products, $extra);
            $total = max($total, count($products));
        }

        return [
            'query' => $query,
            'total' => $total,
            'products' => $products,
            'suggestions' => $this->categorySuggestions($query),
            'resultsUrl' => $this->url->getUrl('catalogsearch/result', ['_query' => ['q' => $query]]),
        ];
    }

    /**
     * "Produits recommandés": products of the configured category, newest first (cached).
     */
    public function recommended(): array
    {
        $store = $this->storeManager->getStore();
        $key = 'marwa_search_reco_' . $store->getId() . '_' . $store->getCurrentCurrencyCode();
        $cached = $this->cache->load($key);
        if ($cached) {
            return $this->serializer->unserialize($cached);
        }
        $collection = $this->baseCollection()->setPageSize($this->config->getLimit())->setCurPage(1);
        $category = $this->recommendedCategory();
        if ($category) {
            $collection->addCategoriesFilter(['in' => [(int)$category->getId()]]);
        }
        $collection->addAttributeToSort('created_at', 'desc')->addAttributeToSort('entity_id', 'desc');
        $products = array_map([$this, 'card'], array_values($collection->getItems()));
        $data = [
            'products' => $products,
            'url' => $category ? $category->getUrl() : $this->url->getUrl('catalogsearch/result'),
        ];
        $this->cache->save(
            $this->serializer->serialize($data),
            $key,
            [self::CACHE_TAG, Product::CACHE_TAG, Category::CACHE_TAG],
            self::CACHE_LIFETIME
        );
        return $data;
    }

    private function loadCards(array $ids): array
    {
        if (!$ids) {
            return [];
        }
        $collection = $this->baseCollection()->addIdFilter($ids);
        $byId = [];
        foreach ($collection as $product) {
            $byId[(int)$product->getId()] = $product;
        }
        $cards = [];
        foreach ($ids as $id) { // keep the search engine's relevance order
            if (isset($byId[$id])) {
                $cards[] = $this->card($byId[$id]);
            }
        }
        return $cards;
    }

    private function nameMatches(string $query, int $limit, array $excludeIds): array
    {
        $collection = $this->baseCollection()->setPageSize($limit)->setCurPage(1);
        $collection->setVisibility($this->visibility->getVisibleInSearchIds());
        foreach (preg_split('/\s+/u', trim($query)) ?: [] as $word) {
            if ($word !== '') {
                $collection->addAttributeToFilter('name', ['like' => '%' . $this->escapeLike($word) . '%']);
            }
        }
        if ($excludeIds) {
            $collection->addAttributeToFilter('entity_id', ['nin' => $excludeIds]);
        }
        $collection->addAttributeToSort('created_at', 'desc');
        return array_map([$this, 'card'], array_values($collection->getItems()));
    }

    private function categorySuggestions(string $query): array
    {
        if (mb_strlen($query) < 2) {
            return [];
        }
        $root = (int)$this->storeManager->getStore()->getRootCategoryId();
        $collection = $this->categoryCollectionFactory->create()
            ->setStoreId((int)$this->storeManager->getStore()->getId())
            ->addAttributeToSelect(['name', 'url_key', 'url_path'])
            ->addAttributeToFilter('is_active', 1)
            ->addAttributeToFilter('level', ['gteq' => 2])
            ->addAttributeToFilter('path', ['like' => '1/' . $root . '/%'])
            ->addAttributeToFilter('name', ['like' => '%' . $this->escapeLike($query) . '%'])
            ->setPageSize(5);
        $out = [];
        foreach ($collection as $category) {
            $out[] = ['label' => (string)$category->getName(), 'url' => (string)$category->getUrl()];
        }
        return $out;
    }

    private function baseCollection(): Collection
    {
        $collection = $this->collectionFactory->create();
        $collection->addAttributeToSelect(['name', 'small_image', 'thumbnail', 'image', 'url_key', 'sku'])
            ->addStoreFilter()
            ->addAttributeToFilter('status', Status::STATUS_ENABLED)
            ->addMinimalPrice()
            ->addFinalPrice()
            ->addTaxPercents()
            ->addUrlRewrite();
        $collection->setVisibility($this->visibility->getVisibleInSiteIds());
        return $collection;
    }

    private function recommendedCategory(): ?Category
    {
        $value = trim($this->config->getRecommendedCategory());
        if ($value === '') {
            return null;
        }
        $collection = $this->categoryCollectionFactory->create()
            ->setStoreId((int)$this->storeManager->getStore()->getId())
            ->addAttributeToSelect(['name', 'url_key', 'url_path'])
            ->addAttributeToFilter('is_active', 1)
            ->setPageSize(1);
        if (ctype_digit($value)) {
            $collection->addAttributeToFilter('entity_id', (int)$value);
        } else {
            $collection->addAttributeToFilter('url_key', $value);
        }
        $category = $collection->getFirstItem();
        return $category && $category->getId() ? $category : null;
    }

    /**
     * One product card: name, link, photo, prices, discount and the try-on data.
     */
    private function card(Product $product): array
    {
        $final = (float)($product->getData('final_price') ?? $product->getFinalPrice());
        $minimal = (float)$product->getData('minimal_price');
        if ($minimal > 0 && ($final <= 0 || $minimal < $final)) {
            $final = $minimal;
        }
        $regular = (float)$product->getData('price');
        $hasDiscount = $regular > 0 && $final > 0 && $final < $regular - 0.01;
        $image = $this->imageHelper->init($product, 'marwa_search_card')->getUrl();
        $tryOn = null;
        if ($this->tryOnConfig->isEnabled() && $this->tryOnConfig->showOnListing()) {
            $tryOn = $this->tryOnConfig->getProductPayload(
                (int)$product->getId(),
                (string)$product->getName(),
                (string)$this->imageHelper->init($product, 'product_base_image')->getUrl(),
                (string)$product->getSku()
            );
        }
        return [
            'id' => (int)$product->getId(),
            'name' => (string)$product->getName(),
            'url' => (string)$product->getProductUrl(),
            'image' => (string)$image,
            'price' => $this->priceCurrency->convertAndFormat($final, false),
            'oldPrice' => $hasDiscount ? $this->priceCurrency->convertAndFormat($regular, false) : null,
            'discount' => $hasDiscount ? (int)round((1 - $final / $regular) * 100) : null,
            'tryOn' => $tryOn,
        ];
    }

    private function escapeLike(string $value): string
    {
        return addcslashes($value, '\\%_');
    }
}
