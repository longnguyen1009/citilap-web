-- Storefront query performance indexes (reduces D1 rows read and eliminates full table scans)

-- 1. Product listing & category sorting (storefront sorts by createdAt DESC and filters by categoryId)
CREATE INDEX IF NOT EXISTS "Product_deletedAt_status_createdAt_idx" ON "Product"("deletedAt", "status", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Product_deletedAt_status_categoryId_createdAt_idx" ON "Product"("deletedAt", "status", "categoryId", "createdAt" DESC);

-- 2. Primary product image lookups (every product card, search result, and PDP)
CREATE INDEX IF NOT EXISTS "ProductImage_productId_isPrimary_sortOrder_idx" ON "ProductImage"("productId", "isPrimary" DESC, "sortOrder" ASC);

-- 3. Active variant price lookups
CREATE INDEX IF NOT EXISTS "ProductVariant_productId_status_price_idx" ON "ProductVariant"("productId", "status", "price");

-- 4. Approved product reviews lookup on PDP
CREATE INDEX IF NOT EXISTS "ContactSubmission_status_handledAt_createdAt_idx" ON "ContactSubmission"("status", "handledAt" DESC, "createdAt" DESC);

-- 5. Published news/post ordering & CMS slug lookups (avoids full table scans in proxy.ts and post.service.ts)
CREATE INDEX IF NOT EXISTS "PostStudio_publicUpdatedAt_idx" ON "PostStudio"("publicUpdatedAt" DESC);
CREATE INDEX IF NOT EXISTS "ProductStudio_published_slug_idx" ON "ProductStudio"(json_extract("published", '$.slug')) WHERE "published" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "PostStudio_published_slug_idx" ON "PostStudio"(json_extract("published", '$.slug')) WHERE "published" IS NOT NULL;
