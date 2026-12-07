# Marwa_ProductFamily

Adds a "De la même famille" feed under the product page: up to 12 products (layout argument `limit`)
from the product's most specific category (for example "Robes" rather than "Vêtements"), or from the
category the shopper came from when it is at least as specific. Order is random on each page build.

Styles live in the theme (`web/css/zara.css`, classes `zr-family` and `zr-feed`).

```bash
bin/magento module:enable Marwa_ProductFamily && bin/magento setup:upgrade
```
