# Marwa_Storefront

Serves the Marwa storefront "V2" from Magento. The storefront is one page drawn in the browser; this module
answers the usual Magento URLs with that page and connects it to the Magento cart and checkout.

The page, its style sheet and its script are **the same files** as the standalone site kept in
`site-marwa-v2/public` (project TRYON-LIVE). They are copied here, unchanged, by
`site-marwa-v2/outils/poser_magento.py`. Do not edit them in this module: edit the standalone site, then run
the tool again.

## What is served

| Magento request | Page shown |
|---|---|
| Home page (`cms/index/index`) | home |
| Category (`catalog/category/view`) | the matching family, or the whole collection for `vetements` and `accessoires` |
| Product (`catalog/product/view`) | product page, when the V2 catalogue holds the product |
| Search results (`catalogsearch/result`) | search results for `q` |
| Cart (`checkout/cart`) | cart |
| Unknown address (`cms/noroute`) | "Page introuvable", with a 404 status |

The browser address becomes the store root followed by the route of the page (`/#/boutique/robes`,
`/#/article/R5485H27`...). A category or a product that the V2 catalogue does not hold is left to the theme,
like every other page: checkout, customer account, CMS pages.

## Cart, checkout, newsletter

- The cart shown is the cart of the Magento session. The page calls the standard controllers
  (`checkout/cart/add`, `checkout/sidebar/updateItemQty`, `checkout/sidebar/removeItem`) and reads the cart back
  from `customer/section/load`.
- `storefront/bridge/index` gives the ids needed for that: attribute ids, option ids by label, entity id by SKU
  (`Model/Bridge.php`).
- "Commander" opens the Magento checkout (`checkout/`). The newsletter form posts to `newsletter/subscriber/new`.

## Files

| Path | Role |
|---|---|
| `Plugin/ServePage.php` | around `execute()` of the six controllers above: returns the page, or lets the controller run |
| `Model/Shell.php` | which request gets which route; writes the absolute URLs and the settings read by `app.js` |
| `Model/Bridge.php`, `Controller/Bridge/Index.php` | ids for the cart |
| `view/frontend/templates/shell.html` | copy of `index.html` |
| `view/frontend/web/v2/` | copies of `styles.css`, `app.js`, `marque/`, `campagne/`, `cabine/` |

## Install

1. Copy the catalogue and the pictures (not in the repository, about 200 MB) to `pub/media/marwa-v2/`:
   `python site-marwa-v2/outils/poser_magento.py --donnees <folder>` writes `donnees/` and `media/` into
   `<folder>`; upload that folder as `pub/media/marwa-v2/`.
2. The products must be the configurable products made by `var/marwa-import/import-variants.php`
   (colour and size options): the page adds a colour and a size to the cart.
3. `bin/magento setup:upgrade`, `bin/magento setup:static-content:deploy -f fr_FR` (production mode),
   `bin/magento cache:flush`.

Without `pub/media/marwa-v2/donnees/catalogue.json` the module does nothing: every page stays with the theme.

## Switch off

Stores > Configuration > Catalog > Storefront V2 > "Serve the V2 Storefront" = No
(or `bin/magento config:set marwa_storefront/general/enabled 0`), then `bin/magento cache:flush`.

## Limits

- The catalogue shown comes from the files in `pub/media/marwa-v2/donnees/`, built from the same import as the
  Magento products. A price, a stock level or a status changed in the admin is applied by the cart and the
  checkout, but the pages show it only after the files are rebuilt.
- The pages are drawn in the browser: search engines that do not run scripts see an empty page.
- The live try-on service is called from the store origin: that origin must be allowed by the service.
