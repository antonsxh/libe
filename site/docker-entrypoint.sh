#!/bin/sh
# Start of the site image (site/Dockerfile): copies the built site to /srv and puts the public
# address from SITE_URL into the tags that want absolute URLs (src/lib/site.ts). Without
# SITE_URL those URLs stay relative. A copy per start, so a changed SITE_URL takes effect on
# restart; with a read-only root file system mount a tmpfs at /srv.
set -eu

marker=https://site-url.libe.invalid
origin=${SITE_URL:-}
origin=${origin%/}

case $origin in
'' | http://* | https://*) ;;
*)
	echo "SITE_URL must start with http:// or https:// (got: $SITE_URL)" >&2
	exit 1
	;;
esac
# Only scheme and host (and port): the site's links are absolute paths from the root.
case ${origin#*://} in
*[!A-Za-z0-9.:-]*)
	echo "SITE_URL must be only scheme and host, like https://libe.example.com (got: $SITE_URL)" >&2
	exit 1
	;;
esac

find /srv -mindepth 1 -delete
cp -R /opt/libe-site/. /srv/
# BusyBox tools (the Caddy image is Alpine): find and sed, nothing GNU-only.
find /srv -type f \( -name '*.html' -o -name '*.txt' \) -exec sed -i "s#$marker#$origin#g" {} +

exec "$@"
