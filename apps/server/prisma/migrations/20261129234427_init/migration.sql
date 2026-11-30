-- CreateTable
CREATE TABLE `users` (
    `id` VARCHAR(191) NOT NULL,
    `pseudo` VARCHAR(20) NOT NULL,
    `pseudo_lower` VARCHAR(20) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `email_verified_at` DATETIME(3) NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role` ENUM('USER', 'MODERATOR', 'ADMIN') NOT NULL DEFAULT 'USER',
    `bio` VARCHAR(280) NULL,
    `avatar_key` VARCHAR(255) NULL,
    `palette` JSON NULL,
    `banned_until` DATETIME(3) NULL,
    `ban_reason` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_pseudo_key`(`pseudo`),
    UNIQUE INDEX `users_pseudo_lower_key`(`pseudo_lower`),
    UNIQUE INDEX `users_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sessions` (
    `id` VARCHAR(64) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `last_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `user_agent` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sessions_user_id_idx`(`user_id`),
    INDEX `sessions_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `auth_tokens` (
    `token_hash` VARCHAR(64) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `purpose` ENUM('EMAIL_VERIFY', 'PASSWORD_RESET') NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `auth_tokens_user_id_purpose_idx`(`user_id`, `purpose`),
    INDEX `auth_tokens_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`token_hash`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `buildings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `slug` VARCHAR(64) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `seed` VARCHAR(128) NOT NULL,

    UNIQUE INDEX `buildings_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `floors` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `building_id` INTEGER NOT NULL,
    `index` INTEGER NOT NULL,
    `name` VARCHAR(60) NOT NULL,

    UNIQUE INDEX `floors_building_id_index_key`(`building_id`, `index`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `zones` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `floor_id` INTEGER NOT NULL,
    `kind` ENUM('ROOM', 'CORRIDOR', 'STAIRWELL', 'FACADE', 'ROOF', 'BASEMENT') NOT NULL,
    `code` VARCHAR(16) NOT NULL,
    `bounds` JSON NOT NULL,

    UNIQUE INDEX `zones_floor_id_code_key`(`floor_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `walls` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(32) NOT NULL,
    `zone_id` INTEGER NOT NULL,
    `pos_x` DOUBLE NOT NULL,
    `pos_y` DOUBLE NOT NULL,
    `pos_z` DOUBLE NOT NULL,
    `yaw` DOUBLE NOT NULL,
    `width_m` DOUBLE NOT NULL,
    `height_m` DOUBLE NOT NULL,
    `canvas_w` INTEGER NOT NULL,
    `canvas_h` INTEGER NOT NULL,
    `surface` ENUM('CONCRETE', 'BRICK', 'PLASTER', 'METAL_SHUTTER', 'TILE', 'WOOD_BOARD') NOT NULL,
    `exterior` BOOLEAN NOT NULL,
    `status` ENUM('FREE', 'LOCKED', 'PUBLISHED') NOT NULL DEFAULT 'FREE',
    `current_version_id` VARCHAR(191) NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `walls_code_key`(`code`),
    UNIQUE INDEX `walls_current_version_id_key`(`current_version_id`),
    INDEX `walls_zone_id_status_idx`(`zone_id`, `status`),
    INDEX `walls_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `wall_locks` (
    `wall_id` INTEGER NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `session_id` VARCHAR(64) NOT NULL,
    `token` VARCHAR(64) NOT NULL,
    `state` ENUM('EDITING', 'IDLE') NOT NULL,
    `version` INTEGER NOT NULL,
    `acquired_at` DATETIME(3) NOT NULL,
    `lease_expires_at` DATETIME(3) NOT NULL,
    `hold_expires_at` DATETIME(3) NULL,
    `last_heartbeat` DATETIME(3) NOT NULL,

    UNIQUE INDEX `wall_locks_token_key`(`token`),
    INDEX `wall_locks_user_id_idx`(`user_id`),
    INDEX `wall_locks_state_lease_expires_at_idx`(`state`, `lease_expires_at`),
    INDEX `wall_locks_state_hold_expires_at_idx`(`state`, `hold_expires_at`),
    PRIMARY KEY (`wall_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `drafts` (
    `id` VARCHAR(191) NOT NULL,
    `wall_id` INTEGER NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `lock_version` INTEGER NOT NULL,
    `strokes_key` VARCHAR(255) NOT NULL,
    `layers_meta` JSON NOT NULL,
    `snapshot_keys` JSON NOT NULL,
    `status` ENUM('ACTIVE', 'ABANDONED') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `expires_at` DATETIME(3) NULL,

    INDEX `drafts_user_id_status_idx`(`user_id`, `status`),
    INDEX `drafts_status_expires_at_idx`(`status`, `expires_at`),
    UNIQUE INDEX `drafts_wall_id_user_id_lock_version_key`(`wall_id`, `user_id`, `lock_version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `graff_versions` (
    `id` VARCHAR(191) NOT NULL,
    `wall_id` INTEGER NOT NULL,
    `author_id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(60) NULL,
    `description` VARCHAR(280) NULL,
    `tags` JSON NOT NULL,
    `strokes_key` VARCHAR(255) NOT NULL,
    `full_key` VARCHAR(255) NOT NULL,
    `medium_key` VARCHAR(255) NOT NULL,
    `thumb_key` VARCHAR(255) NOT NULL,
    `like_count` INTEGER NOT NULL DEFAULT 0,
    `hidden` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `graff_versions_wall_id_created_at_idx`(`wall_id`, `created_at`),
    INDEX `graff_versions_author_id_idx`(`author_id`),
    INDEX `graff_versions_created_at_idx`(`created_at`),
    INDEX `graff_versions_like_count_idx`(`like_count`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `likes` (
    `user_id` VARCHAR(191) NOT NULL,
    `version_id` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `likes_version_id_idx`(`version_id`),
    PRIMARY KEY (`user_id`, `version_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `reports` (
    `id` VARCHAR(191) NOT NULL,
    `version_id` VARCHAR(191) NOT NULL,
    `reporter_id` VARCHAR(191) NOT NULL,
    `reason` ENUM('HATE', 'SEXUAL', 'PERSONAL_DATA', 'SPAM', 'OTHER') NOT NULL,
    `comment` VARCHAR(500) NULL,
    `status` ENUM('OPEN', 'ACTIONED', 'DISMISSED') NOT NULL DEFAULT 'OPEN',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `reports_status_created_at_idx`(`status`, `created_at`),
    UNIQUE INDEX `reports_version_id_reporter_id_key`(`version_id`, `reporter_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` VARCHAR(191) NOT NULL,
    `actor_id` VARCHAR(191) NULL,
    `action` VARCHAR(64) NOT NULL,
    `target` VARCHAR(128) NOT NULL,
    `payload` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_action_created_at_idx`(`action`, `created_at`),
    INDEX `audit_logs_target_idx`(`target`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `auth_tokens` ADD CONSTRAINT `auth_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `floors` ADD CONSTRAINT `floors_building_id_fkey` FOREIGN KEY (`building_id`) REFERENCES `buildings`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `zones` ADD CONSTRAINT `zones_floor_id_fkey` FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `walls` ADD CONSTRAINT `walls_zone_id_fkey` FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `walls` ADD CONSTRAINT `walls_current_version_id_fkey` FOREIGN KEY (`current_version_id`) REFERENCES `graff_versions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `wall_locks` ADD CONSTRAINT `wall_locks_wall_id_fkey` FOREIGN KEY (`wall_id`) REFERENCES `walls`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `wall_locks` ADD CONSTRAINT `wall_locks_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `drafts` ADD CONSTRAINT `drafts_wall_id_fkey` FOREIGN KEY (`wall_id`) REFERENCES `walls`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `drafts` ADD CONSTRAINT `drafts_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `graff_versions` ADD CONSTRAINT `graff_versions_wall_id_fkey` FOREIGN KEY (`wall_id`) REFERENCES `walls`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `graff_versions` ADD CONSTRAINT `graff_versions_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `likes` ADD CONSTRAINT `likes_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `likes` ADD CONSTRAINT `likes_version_id_fkey` FOREIGN KEY (`version_id`) REFERENCES `graff_versions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reports` ADD CONSTRAINT `reports_version_id_fkey` FOREIGN KEY (`version_id`) REFERENCES `graff_versions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reports` ADD CONSTRAINT `reports_reporter_id_fkey` FOREIGN KEY (`reporter_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
