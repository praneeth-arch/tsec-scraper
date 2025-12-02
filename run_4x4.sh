#!/bin/bash

# 4x4 Mode: 4 Districts × 4 Mandals = 16 parallel browsers
# Perfect for 16 vCPU / 32GB RAM EC2 instance

set -e
cd "$(dirname "$0")"

DISTRICTS_IN_PARALLEL=4
SCRIPT_DIR="$(pwd)"

# S3 Configuration
export AWS_REGION=${AWS_REGION:-"ap-south-1"}
export S3_BUCKET=${S3_BUCKET:-"tsec-voter-data"}
ENABLE_S3=${ENABLE_S3:-"true"}

# All 33 districts (names match TSEC website exactly)
districts=(
    "Adilabad:adilabad"
    "Bhadradri:bhadradri"
    "Hanumakonda:hanumakonda"
    "Hyderabad:hyderabad"
    "Jagtial:jagtial"
    "Jangaon:jangaon"
    "Jayashankar Bhupalpally:jayashankar_bhupalpally"
    "Jogulamba Gadwal:jogulamba_gadwal"
    "Kamareddy:kamareddy"
    "Karimnagar:karimnagar"
    "Khammam:khammam"
    "Komaram Bheem:komaram_bheem"
    "Mahabubabad:mahabubabad"
    "Mahabubnagar:mahabubnagar"
    "Mancherial:mancherial"
    "Medak:medak"
    "Medchal-Malkajgiri:medchal_malkajgiri"
    "Mulugu:mulugu"
    "Nagarkurnool:nagarkurnool"
    "Nalgonda:nalgonda"
    "Narayanpet:narayanpet"
    "Nirmal:nirmal"
    "Nizamabad:nizamabad"
    "Peddapalli:peddapalli"
    "Rajanna Sircilla:rajanna_sircilla"
    "Rangareddy:rangareddy"
    "Sangareddy:sangareddy"
    "Siddipet:siddipet"
    "Suryapet:suryapet"
    "Vikarabad:vikarabad"
    "Wanaparthy:wanaparthy"
    "Warangal:warangal"
    "Yadadri Bhongiri:yadadri_bhongiri"
)

mkdir -p output logs

total=${#districts[@]}
total_batches=$(( (total + DISTRICTS_IN_PARALLEL - 1) / DISTRICTS_IN_PARALLEL ))

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "🚀 4×4 MODE: 4 Districts × 4 Mandals = 16 Parallel Browsers"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "💪 Optimized for: 16 vCPU, 32 GB RAM"
echo "📊 Total districts: $total"
echo "📦 Districts per batch: $DISTRICTS_IN_PARALLEL"
echo "📦 Total batches: $total_batches"
echo "⚡ Mandals per district: 4 parallel"
echo "☁️  S3 Bucket: $S3_BUCKET"
echo "☁️  S3 Upload: $ENABLE_S3"
echo "📁 Output: $SCRIPT_DIR/output/"
echo "📝 Logs: $SCRIPT_DIR/logs/"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

start_time=$(date +%s)
batch_num=1

for ((i=0; i<total; i+=DISTRICTS_IN_PARALLEL)); do
    batch=("${districts[@]:i:DISTRICTS_IN_PARALLEL}")
    
    echo ""
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    echo "📦 BATCH $batch_num/$total_batches - Running ${#batch[@]} districts"
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    
    pids=()
    names=()
    
    for entry in "${batch[@]}"; do
        IFS=':' read -r district_name file_prefix <<< "$entry"
        log_file="logs/${file_prefix}.log"
        output_file="output/${file_prefix}.json"
        
        echo "   ▶️  Starting: $district_name"
        
        node -e "
            const runDistrictScraper = require('./district_scraper_4x4');
            runDistrictScraper({
                districtName: '$district_name',
                outputFile: '$SCRIPT_DIR/$output_file',
                enableS3: $ENABLE_S3
            });
        " > "$log_file" 2>&1 &
        
        pids+=($!)
        names+=("$district_name")
        
        sleep 0.5
    done
    
    echo ""
    echo "   ⏳ Waiting for batch $batch_num to complete..."
    echo "   💡 Monitor: tail -f logs/*.log"
    echo ""
    
    # Wait for all districts in this batch
    for idx in "${!pids[@]}"; do
        pid=${pids[$idx]}
        name=${names[$idx]}
        wait $pid
        exit_code=$?
        if [ $exit_code -eq 0 ]; then
            echo "   ✅ $name completed"
        else
            echo "   ❌ $name failed (exit: $exit_code)"
        fi
    done
    
    echo ""
    echo "✅ Batch $batch_num/$total_batches done!"
    
    batch_num=$((batch_num + 1))
    
    # Small delay between batches
    if [ $i -lt $((total - DISTRICTS_IN_PARALLEL)) ]; then
        echo "⏳ 5 second pause before next batch..."
        sleep 5
    fi
done

end_time=$(date +%s)
duration=$((end_time - start_time))
hours=$((duration / 3600))
minutes=$(((duration % 3600) / 60))
seconds=$((duration % 60))

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "🎉 ALL 33 DISTRICTS COMPLETED!"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "⏱️  Total time: ${hours}h ${minutes}m ${seconds}s"
echo "📊 Output: $SCRIPT_DIR/output/"
echo "📝 Logs: $SCRIPT_DIR/logs/"
echo ""

# Count total voters
echo "📊 Counting total voters..."
total_voters=$(cat output/*.json 2>/dev/null | grep -c '"voter_name"' || echo "0")
echo "👥 Total voters scraped: $total_voters"
echo ""

# Final S3 sync
if [ "$ENABLE_S3" = "true" ]; then
    echo "☁️  Final S3 sync..."
    aws s3 sync output/ s3://$S3_BUCKET/voter-data/ --region $AWS_REGION
    echo "✅ All data synced to s3://$S3_BUCKET/voter-data/"
fi

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
