#!/bin/bash

# EC2 Setup Script for TSEC Voter Scraper
# Run this script on a fresh Amazon Linux 2 or Ubuntu EC2 instance

set -e

echo "🚀 Setting up EC2 instance for TSEC Voter Scraper..."

# Detect OS
if [ -f /etc/os-release ]; then
    . /etc/os-release
    OS=$ID
else
    OS="unknown"
fi

echo "📦 Detected OS: $OS"

# Install Node.js 18.x
echo "📦 Installing Node.js..."
if [ "$OS" = "amzn" ] || [ "$OS" = "rhel" ] || [ "$OS" = "centos" ]; then
    curl -fsSL https://rpm.nodesource.com/setup_18.x | sudo bash -
    sudo yum install -y nodejs
elif [ "$OS" = "ubuntu" ] || [ "$OS" = "debian" ]; then
    curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
    sudo apt-get install -y nodejs
fi

# Install dependencies for Playwright
echo "📦 Installing Playwright dependencies..."
if [ "$OS" = "amzn" ] || [ "$OS" = "rhel" ] || [ "$OS" = "centos" ]; then
    sudo yum install -y \
        alsa-lib atk at-spi2-atk cups-libs gtk3 libdrm libXcomposite \
        libXdamage libXrandr mesa-libgbm pango xorg-x11-fonts-100dpi \
        xorg-x11-fonts-75dpi xorg-x11-fonts-cyrillic xorg-x11-fonts-misc \
        xorg-x11-fonts-Type1 xorg-x11-utils nss libxshmfence
elif [ "$OS" = "ubuntu" ] || [ "$OS" = "debian" ]; then
    sudo apt-get update
    sudo apt-get install -y \
        libasound2 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 \
        libgbm1 libgtk-3-0 libnspr4 libnss3 libpango-1.0-0 \
        libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libxshmfence1 \
        xvfb fonts-liberation libappindicator3-1 libu2f-udev libvulkan1
fi

# Install AWS CLI if not present
echo "📦 Installing AWS CLI..."
if ! command -v aws &> /dev/null; then
    if [ "$OS" = "amzn" ]; then
        sudo yum install -y aws-cli
    elif [ "$OS" = "ubuntu" ] || [ "$OS" = "debian" ]; then
        sudo apt-get install -y awscli
    fi
fi

# Create project directory
echo "📁 Setting up project directory..."
mkdir -p ~/tsec-scraper
cd ~/tsec-scraper

# Initialize npm and install dependencies
echo "📦 Installing npm packages..."
npm init -y
npm install playwright csv-writer @aws-sdk/client-s3

# Install Playwright browsers
echo "🌐 Installing Playwright browsers..."
npx playwright install chromium

echo ""
echo "✅ EC2 Setup Complete!"
echo ""
echo "Next steps:"
echo "1. Upload your scraper files to ~/tsec-scraper/"
echo "2. Configure AWS credentials: aws configure"
echo "3. Run: ./run_all_ec2.sh"
