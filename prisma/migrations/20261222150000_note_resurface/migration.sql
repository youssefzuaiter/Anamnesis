-- CreateTable
CREATE TABLE "NoteResurface" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "step" INTEGER NOT NULL DEFAULT 0,
    "nextAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoteResurface_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NoteResurface_noteId_key" ON "NoteResurface"("noteId");

-- CreateIndex
CREATE INDEX "NoteResurface_userId_nextAt_idx" ON "NoteResurface"("userId", "nextAt");

-- AddForeignKey
ALTER TABLE "NoteResurface" ADD CONSTRAINT "NoteResurface_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoteResurface" ADD CONSTRAINT "NoteResurface_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE;
