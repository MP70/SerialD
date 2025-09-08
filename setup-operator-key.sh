#!/bin/bash

# Setup script for generating operator keys for CLI authentication
# This creates Ed25519 keypairs for authenticating CLI users

set -e

OPERATOR_NAME="${1:-admin}"
KEY_DIR="${2:-./operator-keys}"
OPERATOR_DIR="${3:-/etc/serial-agent/operators}"

echo "🔐 Setting up operator key for: $OPERATOR_NAME"
echo "📁 Key directory: $KEY_DIR"
echo "📁 Operator directory: $OPERATOR_DIR"

# Create directories
mkdir -p "$KEY_DIR"
sudo mkdir -p "$OPERATOR_DIR"

# Generate Ed25519 keypair
PRIVATE_KEY="$KEY_DIR/${OPERATOR_NAME}.pem"
PUBLIC_KEY="$KEY_DIR/${OPERATOR_NAME}.pub"
OPERATOR_PUB="$OPERATOR_DIR/${OPERATOR_NAME}.pub"

echo "🔑 Generating Ed25519 keypair..."
openssl genpkey -algorithm Ed25519 -out "$PRIVATE_KEY"
openssl pkey -in "$PRIVATE_KEY" -pubout -out "$PUBLIC_KEY"

# Copy public key to operator directory
sudo cp "$PUBLIC_KEY" "$OPERATOR_PUB"
sudo chown root:root "$OPERATOR_PUB"
sudo chmod 644 "$OPERATOR_PUB"

echo "✅ Keys generated successfully!"
echo ""
echo "📋 Setup Summary:"
echo "   Private key: $PRIVATE_KEY (keep secure!)"
echo "   Public key: $PUBLIC_KEY"
echo "   Operator pubkey: $OPERATOR_PUB"
echo ""
echo "💡 CLI Usage:"
echo "   export OPERATOR_KEY=$PRIVATE_KEY"
echo "   export OPERATOR_ID=$OPERATOR_NAME"
echo "   ./cli/cli.js list"
echo ""
echo "⚠️  Security Notes:"
echo "   - Keep the private key secure and never share it"
echo "   - The public key is installed in $OPERATOR_DIR"
echo "   - Multiple operators can be created with different names"
