-- 0034_product_config_groups.sql: Many-to-many product configuration groups & series index

CREATE TABLE IF NOT EXISTS "ProductConfigGroup" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "brandId" TEXT,
  "description" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT "ProductConfigGroup_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ProductConfigGroup_slug_key" ON "ProductConfigGroup"("slug");
CREATE INDEX IF NOT EXISTS "ProductConfigGroup_brandId_idx" ON "ProductConfigGroup"("brandId");
CREATE INDEX IF NOT EXISTS "ProductConfigGroup_sortOrder_idx" ON "ProductConfigGroup"("sortOrder");

CREATE TABLE IF NOT EXISTS "ProductConfigGroupMember" (
  "groupId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "customLabel" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY ("groupId", "productId"),
  CONSTRAINT "ProductConfigGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ProductConfigGroup" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ProductConfigGroupMember_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "ProductConfigGroupMember_productId_idx" ON "ProductConfigGroupMember"("productId");
CREATE INDEX IF NOT EXISTS "ProductConfigGroupMember_groupId_sortOrder_idx" ON "ProductConfigGroupMember"("groupId", "sortOrder");

CREATE INDEX IF NOT EXISTS "Product_series_idx" ON "Product"("series");
