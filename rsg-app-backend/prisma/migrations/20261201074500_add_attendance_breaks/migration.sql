-- AlterTable
ALTER TABLE `attendance`
    ADD COLUMN `break_seconds` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `break_minutes` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `is_on_break` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `break_started_at` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `attendance_breaks` (
    `id` VARCHAR(191) NOT NULL,
    `attendance_id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `started_at` DATETIME(3) NOT NULL,
    `ended_at` DATETIME(3) NULL,
    `duration_seconds` INTEGER NOT NULL DEFAULT 0,
    `start_request_id` VARCHAR(191) NOT NULL,
    `end_request_id` VARCHAR(191) NULL,
    `device_time` DATETIME(3) NOT NULL,
    `server_time` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `attendance_breaks_start_request_id_key`(`start_request_id`),
    UNIQUE INDEX `attendance_breaks_end_request_id_key`(`end_request_id`),
    INDEX `attendance_breaks_attendance_id_started_at_idx`(`attendance_id`, `started_at`),
    INDEX `attendance_breaks_user_id_started_at_idx`(`user_id`, `started_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `attendance_breaks` ADD CONSTRAINT `attendance_breaks_attendance_id_fkey` FOREIGN KEY (`attendance_id`) REFERENCES `attendance`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attendance_breaks` ADD CONSTRAINT `attendance_breaks_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
