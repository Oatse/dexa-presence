-- CreateTable
CREATE TABLE `attendances` (
    `id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `work_date` DATE NOT NULL,
    `check_in_at` DATETIME(3) NOT NULL,
    `check_out_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `attendances_work_date_employee_id_idx`(`work_date`, `employee_id`),
    UNIQUE INDEX `attendances_employee_id_work_date_key`(`employee_id`, `work_date`),
    PRIMARY KEY (`id`),
    -- Prisma cannot express CHECK constraints, so this one is maintained by hand.
    CONSTRAINT `attendances_check_out_after_check_in` CHECK (`check_out_at` IS NULL OR `check_out_at` >= `check_in_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attendance_evidences` (
    `id` CHAR(36) NOT NULL,
    `attendance_id` CHAR(36) NOT NULL,
    `type` ENUM('CHECK_IN', 'CHECK_OUT') NOT NULL,
    `storage_key` VARCHAR(191) NOT NULL,
    `file_size` INTEGER NOT NULL,
    `idempotency_key` CHAR(36) NOT NULL,
    `request_hash` CHAR(64) NOT NULL,
    `file_hash` CHAR(64) NULL,
    `deleted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `attendance_evidences_storage_key_key`(`storage_key`),
    UNIQUE INDEX `attendance_evidences_idempotency_key_key`(`idempotency_key`),
    INDEX `attendance_evidences_deleted_at_created_at_idx`(`deleted_at`, `created_at`),
    INDEX `attendance_evidences_file_hash_idx`(`file_hash`),
    UNIQUE INDEX `attendance_evidences_attendance_id_type_key`(`attendance_id`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `attendance_evidences` ADD CONSTRAINT `attendance_evidences_attendance_id_fkey` FOREIGN KEY (`attendance_id`) REFERENCES `attendances`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

