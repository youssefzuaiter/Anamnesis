-- CreateTable
CREATE TABLE "NoteSync" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoteSync_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NoteSync_noteId_key" ON "NoteSync"("noteId");

-- CreateIndex
CREATE INDEX "NoteSync_userId_idx" ON "NoteSync"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "NoteSync_userId_path_key" ON "NoteSync"("userId", "path");

-- AddForeignKey
ALTER TABLE "NoteSync" ADD CONSTRAINT "NoteSync_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoteSync" ADD CONSTRAINT "NoteSync_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE;
