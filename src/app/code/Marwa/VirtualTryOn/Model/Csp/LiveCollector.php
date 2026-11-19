<?php
declare(strict_types=1);

namespace Marwa\VirtualTryOn\Model\Csp;

use Magento\Csp\Api\PolicyCollectorInterface;
use Magento\Csp\Model\Policy\FetchPolicy;
use Marwa\VirtualTryOn\ViewModel\Config;

/**
 * Allows the live try-on service in the storefront Content Security Policy.
 *
 * The service is shown in a frame inside the fitting room, so its origin must be listed in frame-src.
 * A collector is used (not a policy added while the page renders) because it also runs for pages
 * served from the full page cache.
 */
class LiveCollector implements PolicyCollectorInterface
{
    public function __construct(private readonly Config $config)
    {
    }

    /**
     * @inheritDoc
     */
    public function collect(array $defaultPolicies = []): array
    {
        $policies = $defaultPolicies;
        if ($this->config->isLiveEnabled() && $this->config->getLiveOrigin() !== '') {
            $policies[] = new FetchPolicy('frame-src', false, [$this->config->getLiveOrigin()]);
        }
        return $policies;
    }
}
