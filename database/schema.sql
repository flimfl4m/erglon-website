-- Erglon Group LTD website: the whole schema, for a fresh database.
-- MySQL 5.7 / MariaDB 10.4 compatible: InnoDB, utf8mb4_unicode_ci, JSON kept in TEXT columns.
-- Every later change is a new numbered file in database/migrations/ AND the same change here.
-- No CREATE DATABASE / USE: the database is chosen by private/config.php.

SET NAMES utf8mb4;

CREATE TABLE categories (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug VARCHAR(100) NOT NULL,
  name VARCHAR(190) NOT NULL,
  intro_md TEXT NULL,
  more_md TEXT NULL,
  note_path VARCHAR(190) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_visible TINYINT(1) NOT NULL DEFAULT 1,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_slug (slug),
  KEY ix_categories_sort (sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE category_translations (
  category_id INT UNSIGNED NOT NULL,
  locale CHAR(2) NOT NULL,
  name VARCHAR(190) NULL,
  intro_md TEXT NULL,
  more_md TEXT NULL,
  source_hashes TEXT NULL,
  origins TEXT NULL,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (category_id, locale),
  CONSTRAINT fk_ct_category FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE products (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug VARCHAR(100) NOT NULL,
  category_id INT UNSIGNED NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'draft',
  name VARCHAR(190) NOT NULL,
  sku VARCHAR(100) NULL,
  summary VARCHAR(600) NOT NULL DEFAULT '',
  description_md MEDIUMTEXT NULL,
  highlights TEXT NULL,
  specs MEDIUMTEXT NULL,
  spec_tables MEDIUMTEXT NULL,
  video_url VARCHAR(300) NULL,
  fov_h DECIMAL(6,2) NULL,
  fov_v DECIMAL(6,2) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  published_at DATETIME NULL,
  deleted_at DATETIME NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_products_slug (slug),
  KEY ix_products_category (category_id, sort_order),
  KEY ix_products_status (status, deleted_at),
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_translations (
  product_id INT UNSIGNED NOT NULL,
  locale CHAR(2) NOT NULL,
  name VARCHAR(190) NULL,
  summary VARCHAR(600) NULL,
  description_md MEDIUMTEXT NULL,
  highlights TEXT NULL,
  specs MEDIUMTEXT NULL,
  spec_tables MEDIUMTEXT NULL,
  source_hashes TEXT NULL,
  origins TEXT NULL,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (product_id, locale),
  CONSTRAINT fk_pt_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_images (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id INT UNSIGNED NOT NULL,
  path_base VARCHAR(255) NOT NULL,
  ext VARCHAR(5) NOT NULL DEFAULT 'webp',
  widths VARCHAR(100) NOT NULL,
  width INT UNSIGNED NOT NULL,
  height INT UNSIGNED NOT NULL,
  alt VARCHAR(300) NOT NULL DEFAULT '',
  alt_i18n TEXT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_primary TINYINT(1) NOT NULL DEFAULT 0,
  origin VARCHAR(10) NOT NULL DEFAULT 'upload',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_pi_product (product_id, sort_order),
  CONSTRAINT fk_pi_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_documents (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id INT UNSIGNED NULL,
  title VARCHAR(190) NOT NULL,
  title_i18n TEXT NULL,
  kind VARCHAR(20) NOT NULL DEFAULT 'other',
  access VARCHAR(10) NOT NULL DEFAULT 'request',
  file_path VARCHAR(255) NULL,
  file_bytes INT UNSIGNED NULL,
  sort_order INT NOT NULL DEFAULT 0,
  origin VARCHAR(10) NOT NULL DEFAULT 'upload',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_pd_product (product_id, sort_order),
  CONSTRAINT fk_pd_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_related (
  product_id INT UNSIGNED NOT NULL,
  related_id INT UNSIGNED NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, related_id),
  KEY ix_pr_related (related_id),
  CONSTRAINT fk_pr_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
  CONSTRAINT fk_pr_related FOREIGN KEY (related_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE slug_redirects (
  old_slug VARCHAR(100) NOT NULL,
  product_id INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (old_slug),
  KEY ix_sr_product (product_id),
  CONSTRAINT fk_sr_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE enquiries (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  form VARCHAR(20) NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'new',
  name VARCHAR(100) NOT NULL,
  email VARCHAR(190) NOT NULL,
  phone VARCHAR(50) NULL,
  company VARCHAR(190) NULL,
  country VARCHAR(100) NULL,
  topic VARCHAR(50) NULL,
  product_id INT UNSIGNED NULL,
  product_name VARCHAR(190) NULL,
  message TEXT NULL,
  extra TEXT NULL,
  locale CHAR(2) NOT NULL DEFAULT 'en',
  page_path VARCHAR(255) NULL,
  consent_at DATETIME NULL,
  ip_hash CHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  mail_sent TINYINT(1) NOT NULL DEFAULT 0,
  admin_note TEXT NULL,
  handled_by INT UNSIGNED NULL,
  handled_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_enq_status (status, created_at),
  KEY ix_enq_form (form, created_at),
  KEY ix_enq_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE newsletter_subscribers (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  email VARCHAR(190) NOT NULL,
  locale CHAR(2) NOT NULL DEFAULT 'en',
  status VARCHAR(15) NOT NULL DEFAULT 'subscribed',
  token_hash CHAR(64) NOT NULL,
  consent_at DATETIME NULL,
  ip_hash CHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ns_email (email),
  KEY ix_ns_token (token_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  email VARCHAR(190) NOT NULL,
  name VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(10) NOT NULL DEFAULT 'editor',
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  disabled_at DATETIME NULL,
  last_login_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_au_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_sessions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  csrf_token CHAR(64) NOT NULL,
  ip_hash CHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_as_token (token_hash),
  KEY ix_as_user (user_id),
  CONSTRAINT fk_as_user FOREIGN KEY (user_id) REFERENCES admin_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE password_resets (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_pr_token (token_hash),
  KEY ix_pr_user (user_id),
  CONSTRAINT fk_pwr_user FOREIGN KEY (user_id) REFERENCES admin_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE settings (
  name VARCHAR(64) NOT NULL,
  value MEDIUMTEXT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE rate_limits (
  bucket CHAR(64) NOT NULL,
  hits INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at INT UNSIGNED NOT NULL,
  PRIMARY KEY (bucket),
  KEY ix_rl_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_log (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NULL,
  action VARCHAR(40) NOT NULL,
  entity VARCHAR(30) NULL,
  entity_id INT UNSIGNED NULL,
  detail TEXT NULL,
  ip_hash CHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_al_created (created_at),
  KEY ix_al_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- News (database/migrations/004_news_tables.sql creates the same tables on a database set up before them).
CREATE TABLE news_posts (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug VARCHAR(120) NOT NULL,
  source_lang CHAR(2) NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'draft',
  official TINYINT(1) NOT NULL DEFAULT 0,
  post_date DATE NOT NULL,
  published_at DATETIME NULL,
  title VARCHAR(255) NOT NULL,
  excerpt VARCHAR(600) NOT NULL DEFAULT '',
  description VARCHAR(500) NULL,
  cover_image_id INT UNSIGNED NULL,
  cover_alt VARCHAR(500) NULL,
  body_md MEDIUMTEXT NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  deleted_at DATETIME NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_news_posts_slug (slug),
  KEY ix_news_posts_status (status, deleted_at),
  KEY ix_news_posts_date (post_date, published_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE news_translations (
  post_id INT UNSIGNED NOT NULL,
  locale CHAR(2) NOT NULL,
  title VARCHAR(255) NULL,
  excerpt VARCHAR(600) NULL,
  description VARCHAR(500) NULL,
  cover_alt VARCHAR(500) NULL,
  body_md MEDIUMTEXT NULL,
  source_hashes TEXT NULL,
  origins TEXT NULL,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (post_id, locale),
  CONSTRAINT fk_nt_post FOREIGN KEY (post_id) REFERENCES news_posts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE news_images (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  post_id INT UNSIGNED NOT NULL,
  path_base VARCHAR(255) NOT NULL,
  ext VARCHAR(5) NOT NULL DEFAULT 'webp',
  widths VARCHAR(100) NOT NULL DEFAULT '',
  width INT UNSIGNED NOT NULL,
  height INT UNSIGNED NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  origin VARCHAR(10) NOT NULL DEFAULT 'upload',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_ni_post (post_id, sort_order),
  CONSTRAINT fk_ni_post FOREIGN KEY (post_id) REFERENCES news_posts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE news_attachments (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  post_id INT UNSIGNED NOT NULL,
  label VARCHAR(190) NOT NULL,
  label_i18n TEXT NULL,
  file_path VARCHAR(255) NOT NULL,
  ext VARCHAR(5) NOT NULL,
  file_bytes INT UNSIGNED NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  origin VARCHAR(10) NOT NULL DEFAULT 'upload',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_na_post (post_id, sort_order),
  CONSTRAINT fk_na_post FOREIGN KEY (post_id) REFERENCES news_posts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE news_slug_redirects (
  old_slug VARCHAR(120) NOT NULL,
  post_id INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (old_slug),
  KEY ix_nsr_post (post_id),
  CONSTRAINT fk_nsr_post FOREIGN KEY (post_id) REFERENCES news_posts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
