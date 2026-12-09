<?php
// The news tables are not in the database yet (v1.0.0 schema before the news migration): the news API answers 503 and
// the publisher leaves the news pages it published before as they are.
declare(strict_types=1);

final class NewsUnavailable extends RuntimeException
{
}
