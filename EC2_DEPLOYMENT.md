# TSEC Voter Scraper - EC2 Deployment Guide (4×4 Mode)

## Overview

This scraper runs in **4×4 mode**: 4 districts in parallel, each with 4 mandals in parallel = **16 concurrent browsers**.

Optimized for **16 vCPU / 32 GB RAM** EC2 instances.

## Quick Start

### 1. Launch EC2 Instance

**Recommended specs:**
- **Instance type:** `c5.4xlarge` (16 vCPU, 32 GB RAM) 
- **AMI:** Amazon Linux 2 or Ubuntu 22.04
- **Storage:** 100 GB SSD
- **Security Group:** Allow SSH (port 22)

### 2. Create S3 Bucket

```bash
aws s3 mb s3://tsec-voter-data --region ap-south-1
```

### 3. Attach IAM Role to EC2

Create an IAM role with this policy and attach to your EC2:

```json
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Effect": "Allow",
            "Action": [
                "s3:PutObject",
                "s3:GetObject",
                "s3:ListBucket"
            ],
            "Resource": [
                "arn:aws:s3:::tsec-voter-data",
                "arn:aws:s3:::tsec-voter-data/*"
            ]
        }
    ]
}
```

### 4. SSH into EC2 and Setup

```bash
ssh -i your-key.pem ec2-user@<EC2-PUBLIC-IP>

# Create working directory
mkdir -p ~/tsec-scraper
cd ~/tsec-scraper
```

Upload files from your local machine:
```bash
scp -i your-key.pem -r /Users/praneeth/Raviga/demo/* ec2-user@<EC2-IP>:~/tsec-scraper/
```

### 5. Run Setup Script

```bash
cd ~/tsec-scraper
chmod +x ec2_setup.sh
./ec2_setup.sh
```

### 6. Install Dependencies

```bash
npm install
npx playwright install chromium
npx playwright install-deps chromium
```

### 7. Configure Environment

```bash
# Set your S3 bucket name
export S3_BUCKET="tsec-voter-data"
export AWS_REGION="ap-south-1"
export ENABLE_S3="true"  # Set to "false" for local-only mode
```

### 8. Run the Scraper

```bash
chmod +x run_4x4.sh

# Run in screen/tmux so it continues if you disconnect
screen -S scraper
./run_4x4.sh

# Detach: Ctrl+A, D
# Reattach: screen -r scraper
```

## NPM Scripts

```bash
# Full run with S3 upload
npm run scrape

# Local-only mode (no S3)
npm run scrape:local

# Explicit S3 mode
npm run scrape:s3
```

## Using tmux (alternative)

```bash
tmux new -s scraper
./run_4x4.sh

# Detach: Ctrl+B, D
# Reattach: tmux attach -t scraper
```

## Monitoring

### Check progress
```bash
# View running processes
ps aux | grep node

# Check logs (all districts)
tail -f logs/*.log

# Check specific district
tail -f logs/adilabad.log

# Check S3 uploads
aws s3 ls s3://tsec-voter-data/voter-data/ --recursive
```

### Check output file sizes
```bash
ls -lh output/
du -sh output/
```

## File Structure

```
~/tsec-scraper/
├── district_scraper_4x4.js    # Main scraper (4 mandals parallel + S3)
├── run_4x4.sh                 # Orchestrator (4 districts parallel)
├── s3_uploader.js             # S3 upload module
├── ec2_setup.sh               # EC2 setup script
├── package.json               # Dependencies
├── output/                    # Local JSON output
│   ├── adilabad.json
│   ├── karimnagar.json
│   └── ...
└── logs/                      # Scraper logs
    ├── adilabad.log
    ├── karimnagar.log
    └── ...
```

## S3 Output Structure

Data is uploaded after **every GP completion** for safety:

```
s3://tsec-voter-data/
└── voter-data/
    └── 2024-12-02/
        ├── adilabad.json
        ├── karimnagar.json
        └── ...
```

## Cost Estimate (c5.4xlarge - 16 vCPU, 32GB)

| Resource | Specs | Hours | Cost/hr | Total |
|----------|-------|-------|---------|-------|
| EC2 c5.4xlarge | 16 vCPU, 32GB | ~8 | $0.68 | ~$5.44 |
| S3 Storage | ~50 GB | - | - | ~$1.15 |
| S3 Requests | PUT | - | - | ~$0.25 |
| **Total** | | | | **~$7** |

**Estimated time: 6-8 hours** for all 33 districts

## Troubleshooting

### Browser crashes
```bash
# Check if Playwright dependencies are installed
npx playwright install-deps chromium
```

### S3 permission denied
```bash
# Verify IAM role is attached
aws sts get-caller-identity

# Test S3 access
aws s3 ls s3://tsec-voter-data/
```

### Out of memory
```bash
# The 4x4 mode requires 32GB RAM
# If running on smaller instance, reduce parallelism:
# Edit run_4x4.sh: DISTRICTS_IN_PARALLEL=2
```

### Check failed districts
```bash
# Look for error in logs
grep -l "Error\|failed" logs/*.log

# Re-run specific district manually
node -e "require('./district_scraper_4x4')({ districtName: 'Adilabad', outputFile: './output/adilabad.json', enableS3: true })"
```
