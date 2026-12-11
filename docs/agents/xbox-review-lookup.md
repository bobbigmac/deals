# Xbox review lookup

When the user explicitly asks for review context around one Xbox product, the public Xbox web-store endpoint documented in the storefront-endpoint provenance is:

```http
GET https://emerald.xboxservices.com/xboxcomfd/ratingsandreviews/summaryandreviews/{PRODUCT_ID}?locale=en-GB&orderBy=MostRecent&itemCount=25&starFilter=NoFilter
ms-cv: AAAAAAAAAAAAAAAAAAAAAA.1
x-ms-api-version: 1.0
```

Pagination uses response header `x-ms-ct`; send that value back as the `x-ms-ct` request header. `ratingsSummary.totalRatingsCount` includes ratings without written review text, while `totalReviews` is the written-review count exposed by the endpoint.

Do not bulk crawl reviews for the deals site. Fetch one game only when the user explicitly wants that context, pace requests, and do not copy cookies or authorization headers.
