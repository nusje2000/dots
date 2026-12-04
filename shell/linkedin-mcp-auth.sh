#!/usr/bin/env bash

set -euo pipefail

export OP_ACCOUNT="riotbyte"
ref="op://Employee/LinkedIN App"

export LINKEDIN_CLIENT_ID="$(op read "${ref}/client-id")"
export LINKEDIN_CLIENT_SECRET="$(op read "${ref}/client-secret")"
export LINKEDIN_OAUTH_PORT=9876

exec linkedin-mcp auth
