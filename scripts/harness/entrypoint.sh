#!/bin/sh
# Make 127.0.0.1:3307 inside the container reach the database container, so the same config.php works here.
set -e
socat TCP-LISTEN:3307,bind=127.0.0.1,fork,reuseaddr "TCP:${DB_HOST:-erglon-db}:3306" &
exec "$@"
