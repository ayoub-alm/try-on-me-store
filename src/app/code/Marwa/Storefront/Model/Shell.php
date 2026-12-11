<?php
declare(strict_types=1);

namespace Marwa\Storefront\Model;

use Magento\Catalog\Api\CategoryRepositoryInterface;
use Magento\Catalog\Model\Product\Attribute\Source\Status;
use Magento\Catalog\Model\Product\Visibility;
use Magento\Catalog\Model\ResourceModel\Product as ProductResource;
use Magento\Framework\App\CacheInterface;
use Magento\Framework\App\Config\ScopeConfigInterface;
use Magento\Framework\App\Filesystem\DirectoryList;
use Magento\Framework\App\Request\Http as HttpRequest;
use Magento\Framework\App\RequestInterface;
use Magento\Framework\Exception\NoSuchEntityException;
use Magento\Framework\Filesystem;
use Magento\Framework\Filesystem\Directory\ReadFactory;
use Magento\Framework\Filesystem\Directory\ReadInterface;
use Magento\Framework\Module\Dir;
use Magento\Framework\Module\Dir\Reader as ModuleReader;
use Magento\Framework\UrlInterface;
use Magento\Framework\View\Asset\Repository as AssetRepository;
use Magento\Framework\View\DesignLoader;
use Magento\Store\Model\ScopeInterface;
use Magento\Store\Model\StoreManagerInterface;

/**
 * The V2 storefront is one HTML page (view/frontend/templates/shell.html) drawn in the browser by
 * view/frontend/web/v2/app.js. Both files, the style sheet and the pictures of the brand are copied unchanged
 * from the standalone site (site-marwa-v2/public) by its tool outils/poser_magento.py, so the two sites cannot
 * drift apart. The catalogue (donnees/) and the product pictures (media/) are read from pub/media/<data_path>/.
 *
 * This class decides which Magento requests get that page, and writes the few values that differ from the
 * standalone site: absolute URLs of the files, and the settings read by app.js (attribute data-magento).
 */
class Shell
{
    /** Route of app.js for an address that does not exist (the plugin answers it with a 404 status). */
    public const ROUTE_NOT_FOUND = '#/introuvable';

    private const CONFIG = 'marwa_storefront/general/';
    private const TEMPLATE = 'frontend/templates/shell.html';
    private const ASSETS = 'Marwa_Storefront::v2/';

    /**
     * Category URL key => family of the V2 catalogue, when the two differ.
     * Same table as FAMILLES in site-marwa-v2/construire.py (outils/poser_magento.py checks that they agree).
     */
    private const FAMILIES = [
        'blouses-chemises' => 'chemises',
        'gilets-kimonos' => 'gilets',
        'denim' => 'jeans',
        't-shirts' => 'tops',
        'manteaux-femme' => 'manteaux',
    ];

    /** Parent categories without a page of their own in the V2 storefront: the whole collection is shown. */
    private const WHOLE_COLLECTION = ['vetements', 'accessoires'];

    /** Footer sentence of the standalone demonstration, wrong on a real store, and the sentence that replaces it. */
    private const DEMO_NOTE = 'Version 2, démonstration locale. Photos des articles : catalogue officiel. '
        . 'Visuels de campagne générés par IA à partir de ces photos. Aucune commande n\'est transmise.';
    private const STORE_NOTE = 'Photos des articles : catalogue officiel. '
        . 'Visuels de campagne générés par IA à partir de ces photos.';

    private ?bool $available = null;

    public function __construct(
        private readonly ScopeConfigInterface $scopeConfig,
        private readonly StoreManagerInterface $storeManager,
        private readonly RequestInterface $request,
        private readonly UrlInterface $urlBuilder,
        private readonly AssetRepository $assetRepository,
        private readonly DesignLoader $designLoader,
        private readonly Filesystem $filesystem,
        private readonly ReadFactory $readFactory,
        private readonly ModuleReader $moduleReader,
        private readonly CategoryRepositoryInterface $categoryRepository,
        private readonly ProductResource $productResource,
        private readonly CacheInterface $cache
    ) {
    }

    /**
     * True when the storefront is switched on and its page and catalogue are in place.
     * Otherwise every page is left to the theme: a half-installed module never breaks the store.
     */
    public function isAvailable(): bool
    {
        if ($this->available === null) {
            $this->available = $this->scopeConfig->isSetFlag(self::CONFIG . 'enabled', ScopeInterface::SCOPE_STORE)
                && $this->view()->isFile(self::TEMPLATE)
                && $this->media()->isFile($this->dataPath() . '/donnees/catalogue.json');
        }
        return $this->available;
    }

    /**
     * Route of app.js for the current request, or null when Magento must draw the page itself
     * (storefront switched off, category or product that the V2 catalogue does not hold).
     */
    public function route(RequestInterface $request): ?string
    {
        if (!$request instanceof HttpRequest || !$this->isAvailable()) {
            return null;
        }
        switch ($request->getFullActionName()) {
            case 'cms_index_index':
                return '#/';
            case 'cms_noroute_index':
                return self::ROUTE_NOT_FOUND;
            case 'catalog_category_view':
                return $this->categoryRoute((int)$request->getParam('id'));
            case 'catalog_product_view':
                return $this->productRoute((int)$request->getParam('id'));
            case 'catalogsearch_result_index':
                $query = trim((string)$request->getParam('q'));
                return $query === '' ? '#/recherche' : '#/recherche/' . rawurlencode($query);
            case 'checkout_cart_index':
                return '#/panier';
        }
        return null;
    }

    /**
     * The page, ready to send: the copied HTML with absolute URLs and the settings of this store.
     */
    public function html(string $route): string
    {
        $this->designLoader->load(); // theme and locale are needed to resolve the URLs of the static files
        $secure = $this->request->isSecure();
        $store = $this->storeManager->getStore();
        $asset = fn (string $file): string => $this->assetRepository->getUrlWithParams(self::ASSETS . $file, ['_secure' => $secure]);
        $icon = $asset('marque/icone.png');
        $base = (string)$store->getBaseUrl(UrlInterface::URL_TYPE_LINK, $secure);
        $data = (string)$store->getBaseUrl(UrlInterface::URL_TYPE_MEDIA, $secure) . $this->dataPath() . '/';

        // Read by app.js (the keys are its own words).
        $settings = [
            'base' => $base,                                             // Magento URLs are built from it
            'racine' => (string)(parse_url($base, PHP_URL_PATH) ?: '/'), // address shown by the browser
            'route' => $route,                                           // page asked through a Magento URL
            'actifs' => substr($icon, 0, -strlen('marque/icone.png')),   // campagne/ and cabine/
            'fichiers' => [                                              // files whose name changes when they are minified
                'cabine/tryon.js' => $asset('cabine/tryon.js'),
                'cabine/tryon.css' => $asset('cabine/tryon.css'),
            ],
            'donnees' => $data,                                          // donnees/ and media/
            'pont' => $this->urlBuilder->getUrl('storefront/bridge/index'),
            'commande' => $this->urlBuilder->getUrl('checkout'),
            'lettre' => $this->urlBuilder->getUrl('newsletter/subscriber/new'),
            'cabine' => $this->liveUrl(),
        ];
        $json = json_encode($settings, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $e = static fn (string $value): string => htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');

        $private = $route === self::ROUTE_NOT_FOUND || $route === '#/panier' || str_starts_with($route, '#/recherche');
        $robots = $private ? 'NOINDEX,FOLLOW' : ($this->value('design/search_engine_robots/default_robots') ?: 'INDEX,FOLLOW');

        return strtr($this->view()->readFile(self::TEMPLATE), [
            '<meta name="robots" content="noindex,nofollow">' => '<meta name="robots" content="' . $e($robots) . '">',
            '<link rel="icon" type="image/png" href="marque/icone.png">'
                => '<link rel="icon" type="image/png" href="' . $e($icon) . '">',
            '<link rel="preload" as="fetch" href="donnees/catalogue.json" crossorigin>'
                => '<link rel="preload" as="fetch" href="' . $e($data . 'donnees/catalogue.json') . '" crossorigin>',
            '<link rel="stylesheet" href="styles.css">' => '<link rel="stylesheet" href="' . $e($asset('styles.css')) . '">',
            '<script src="app.js"></script>'
                => '<script src="' . $e($asset('app.js')) . '" data-magento="' . $e($json) . '"></script>',
            '<link rel="stylesheet" href="section-looks/looks.css">'
                => '<link rel="stylesheet" href="' . $e($asset('section-looks/looks.css')) . '">',
            '<script src="section-looks/looks.js"></script>'
                => '<script src="' . $e($asset('section-looks/looks.js')) . '"></script>',
            '<link rel="stylesheet" href="bulles/bulles.css">'
                => '<link rel="stylesheet" href="' . $e($asset('bulles/bulles.css')) . '">',
            self::DEMO_NOTE => self::STORE_NOTE,
        ]);
    }

    /**
     * Folder of pub/media that holds donnees/ and media/ (letters, digits, dash and underscore only).
     */
    public function dataPath(): string
    {
        $path = trim($this->value(self::CONFIG . 'data_path'), " \t/\\");
        return preg_match('/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/', $path) ? $path : 'marwa-v2';
    }

    private function categoryRoute(int $id): ?string
    {
        try {
            $category = $this->categoryRepository->get($id, (int)$this->storeManager->getStore()->getId());
        } catch (NoSuchEntityException $e) {
            return null;
        }
        if (!$category->getIsActive()) {
            return null;
        }
        $key = (string)$category->getUrlKey();
        if (in_array($key, self::WHOLE_COLLECTION, true)) {
            return '#/boutique/tout';
        }
        $family = self::FAMILIES[$key] ?? $key;
        return in_array($family, $this->families(), true) ? '#/boutique/' . rawurlencode($family) : null;
    }

    private function productRoute(int $id): ?string
    {
        if ($id <= 0) {
            return null;
        }
        $storeId = (int)$this->storeManager->getStore()->getId();
        if ((int)$this->productResource->getAttributeRawValue($id, 'status', $storeId) !== Status::STATUS_ENABLED
            || (int)$this->productResource->getAttributeRawValue($id, 'visibility', $storeId) === Visibility::VISIBILITY_NOT_VISIBLE
        ) {
            return null;
        }
        $sku = (string)($this->productResource->getProductsSku([$id])[0]['sku'] ?? '');
        if ($sku === '' || strpbrk($sku, "/\\\0") !== false || str_contains($sku, '..')) {
            return null;
        }
        // One file per product of the V2 catalogue: without it the theme keeps the product page.
        return $this->media()->isFile($this->dataPath() . '/donnees/fiches/' . $sku . '.json')
            ? '#/article/' . rawurlencode($sku)
            : null;
    }

    /**
     * Families of the V2 catalogue, read once per version of the catalogue file.
     *
     * @return string[]
     */
    private function families(): array
    {
        $file = $this->dataPath() . '/donnees/catalogue.json';
        $key = 'marwa_storefront_families_' . hash('sha256', $file . '|' . ($this->media()->stat($file)['mtime'] ?? ''));
        $cached = $this->cache->load($key);
        if (is_string($cached) && $cached !== '') {
            return explode(',', $cached);
        }
        $catalogue = json_decode($this->media()->readFile($file), true);
        $families = array_values(array_filter(array_map('strval', array_column($catalogue['familles'] ?? [], 'id'))));
        if ($families) {
            $this->cache->save(implode(',', $families), $key, [], 86400);
        }
        return $families;
    }

    /**
     * Address of the live try-on service set for Marwa_VirtualTryOn; empty, app.js keeps its own.
     */
    private function liveUrl(): string
    {
        $url = rtrim($this->value('marwa_virtualtryon/live/url'), '/');
        return str_starts_with($url, 'https://') ? $url : '';
    }

    private function view(): ReadInterface
    {
        return $this->readFactory->create($this->moduleReader->getModuleDir(Dir::MODULE_VIEW_DIR, 'Marwa_Storefront'));
    }

    private function media(): ReadInterface
    {
        return $this->filesystem->getDirectoryRead(DirectoryList::MEDIA);
    }

    private function value(string $path): string
    {
        return trim((string)$this->scopeConfig->getValue($path, ScopeInterface::SCOPE_STORE));
    }
}
