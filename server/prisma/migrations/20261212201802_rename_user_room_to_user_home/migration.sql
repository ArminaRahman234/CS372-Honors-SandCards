/*
  Warnings:

  - You are about to drop the `user_rooms` table. If the table is not empty, all the data it contains will be lost.
  - Made the column `email` on table `users` required. This step will fail if there are existing NULL values in that column.
  - Made the column `name` on table `users` required. This step will fail if there are existing NULL values in that column.

*/
-- DropForeignKey
ALTER TABLE "user_rooms" DROP CONSTRAINT "user_rooms_room_id_fkey";

-- DropForeignKey
ALTER TABLE "user_rooms" DROP CONSTRAINT "user_rooms_user_id_fkey";

-- AlterTable
ALTER TABLE "users" ALTER COLUMN "email" SET NOT NULL,
ALTER COLUMN "name" SET NOT NULL;

-- DropTable
DROP TABLE "user_rooms";

-- CreateTable
CREATE TABLE "user_homes" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "room_id" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'PLAYER',
    "last_played_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_homes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_homes_user_id_last_played_at_idx" ON "user_homes"("user_id", "last_played_at");

-- CreateIndex
CREATE UNIQUE INDEX "user_homes_user_id_room_id_key" ON "user_homes"("user_id", "room_id");

-- AddForeignKey
ALTER TABLE "user_homes" ADD CONSTRAINT "user_homes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_homes" ADD CONSTRAINT "user_homes_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("room_id") ON DELETE CASCADE ON UPDATE CASCADE;
