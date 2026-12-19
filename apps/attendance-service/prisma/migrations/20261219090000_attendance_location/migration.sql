ALTER TABLE `attendance_evidences`
  ADD COLUMN `latitude` DECIMAL(9,6) NULL,
  ADD COLUMN `longitude` DECIMAL(9,6) NULL,
  ADD COLUMN `accuracy_m` DECIMAL(10,2) NULL,
  ADD COLUMN `altitude_m` DECIMAL(10,2) NULL,
  ADD COLUMN `device_captured_at` DATETIME(3) NULL,
  ADD CONSTRAINT `evidence_location_complete` CHECK (
    (`latitude` IS NULL AND `longitude` IS NULL AND `accuracy_m` IS NULL
      AND `altitude_m` IS NULL AND `device_captured_at` IS NULL)
    OR (`latitude` IS NOT NULL AND `longitude` IS NOT NULL AND `accuracy_m` IS NOT NULL)
  ),
  ADD CONSTRAINT `evidence_latitude_range` CHECK (`latitude` BETWEEN -90 AND 90),
  ADD CONSTRAINT `evidence_longitude_range` CHECK (`longitude` BETWEEN -180 AND 180),
  ADD CONSTRAINT `evidence_accuracy_range` CHECK (`accuracy_m` BETWEEN 0 AND 1000000),
  ADD CONSTRAINT `evidence_altitude_range` CHECK (`altitude_m` BETWEEN -12000 AND 100000),
  ADD CONSTRAINT `evidence_device_time_range` CHECK (
    `device_captured_at` IS NULL OR `device_captured_at` >= '1000-01-01 00:00:00.000'
  );
