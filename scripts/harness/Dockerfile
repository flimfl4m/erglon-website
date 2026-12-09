# Local PHP harness: PHP 8.1 (the version .rebuildly.json promises) with pdo_mysql, GD (JPEG/WebP) and socat.
FROM php:8.1-cli
RUN apt-get update \
 && apt-get install -y --no-install-recommends socat libjpeg62-turbo-dev libpng-dev libwebp-dev libfreetype6-dev \
 && docker-php-ext-configure gd --with-jpeg --with-webp --with-freetype \
 && docker-php-ext-install -j"$(nproc)" gd pdo_mysql \
 && rm -rf /var/lib/apt/lists/*
COPY php.ini /usr/local/etc/php/conf.d/zz-erglon.ini
COPY entrypoint.sh /usr/local/bin/erglon-entrypoint
RUN chmod 0755 /usr/local/bin/erglon-entrypoint
WORKDIR /app
ENTRYPOINT ["erglon-entrypoint"]
CMD ["php", "-S", "0.0.0.0:8080", "-t", "/app/dist", "/app/scripts/dev-router.php"]
