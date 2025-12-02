const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const fs = require('fs');
const path = require('path');

// Configure S3 - uses EC2 IAM role or AWS credentials
const s3Client = new S3Client({ 
    region: process.env.AWS_REGION || 'ap-south-1'  // Mumbai region, change as needed
});

const S3_BUCKET = process.env.S3_BUCKET || 'tsec-voter-data';  // Change this to your bucket name

async function uploadToS3(filePath, s3Key) {
    try {
        const fileContent = fs.readFileSync(filePath);
        
        const command = new PutObjectCommand({
            Bucket: S3_BUCKET,
            Key: s3Key,
            Body: fileContent,
            ContentType: 'application/json'
        });

        await s3Client.send(command);
        console.log(`   ☁️  Uploaded to S3: s3://${S3_BUCKET}/${s3Key}`);
        return true;
    } catch (error) {
        console.error(`   ❌ S3 upload failed: ${error.message}`);
        return false;
    }
}

async function uploadDistrictData(districtName, localFilePath) {
    const timestamp = new Date().toISOString().split('T')[0];  // YYYY-MM-DD
    const s3Key = `voter-data/${timestamp}/${districtName}.json`;
    return await uploadToS3(localFilePath, s3Key);
}

async function uploadAllOutputFiles() {
    const outputDir = path.join(__dirname, 'output');
    
    if (!fs.existsSync(outputDir)) {
        console.log('No output directory found');
        return;
    }

    const files = fs.readdirSync(outputDir).filter(f => f.endsWith('.json'));
    console.log(`\n☁️  Uploading ${files.length} files to S3...`);

    for (const file of files) {
        const districtName = file.replace('.json', '');
        const localPath = path.join(outputDir, file);
        await uploadDistrictData(districtName, localPath);
    }

    console.log('\n✅ All files uploaded to S3!');
}

module.exports = { uploadToS3, uploadDistrictData, uploadAllOutputFiles, S3_BUCKET };

// If run directly, upload all existing output files
if (require.main === module) {
    uploadAllOutputFiles();
}
