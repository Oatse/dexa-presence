#!/usr/bin/env bash
# Runs once on an empty volume. Each service user reaches only its own database and Prisma shadow database.
set -euo pipefail

MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql --protocol=socket -uroot <<SQL
CREATE DATABASE workforce_db;
CREATE DATABASE workforce_shadow;
CREATE DATABASE attendance_db;
CREATE DATABASE attendance_shadow;
CREATE USER '$WORKFORCE_DB_USER'@'%' IDENTIFIED BY '$WORKFORCE_DB_PASSWORD';
CREATE USER '$ATTENDANCE_DB_USER'@'%' IDENTIFIED BY '$ATTENDANCE_DB_PASSWORD';
GRANT ALL PRIVILEGES ON workforce_db.* TO '$WORKFORCE_DB_USER'@'%';
GRANT ALL PRIVILEGES ON workforce_shadow.* TO '$WORKFORCE_DB_USER'@'%';
GRANT ALL PRIVILEGES ON attendance_db.* TO '$ATTENDANCE_DB_USER'@'%';
GRANT ALL PRIVILEGES ON attendance_shadow.* TO '$ATTENDANCE_DB_USER'@'%';
SQL
