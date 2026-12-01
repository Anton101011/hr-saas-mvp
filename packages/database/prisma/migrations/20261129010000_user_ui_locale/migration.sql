CREATE TYPE "UiLocale" AS ENUM ('PT_BR', 'ZH_CN');
ALTER TABLE "User" ADD COLUMN "uiLocale" "UiLocale";
