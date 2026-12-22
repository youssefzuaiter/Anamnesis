-- A canvas card can carry a picked colour (one of six names, checked by the app); NULL means the colour of its kind. Additive: the previous release ignores it.
ALTER TABLE "CanvasCard" ADD COLUMN "color" TEXT;
