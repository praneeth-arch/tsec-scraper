const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

// Try to load S3 uploader (only available on EC2 with AWS SDK)
let uploadToS3 = null;
try {
    const { uploadDistrictData } = require('./s3_uploader');
    uploadToS3 = uploadDistrictData;
} catch (e) {
    // S3 not available (running locally without AWS SDK)
}

// Concurrency settings
const MANDALS_IN_PARALLEL = 4;  // 4 mandals per district

function ensureOutputFile(outputFile) {
    const dir = path.dirname(outputFile);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(outputFile)) {
        fs.writeFileSync(outputFile, JSON.stringify([], null, 2));
    }
}

// Thread-safe JSON append using lock file
async function saveToJSON(outputFile, data) {
    const lockFile = outputFile + '.lock';
    let retries = 0;
    
    while (fs.existsSync(lockFile) && retries < 100) {
        await new Promise(resolve => setTimeout(resolve, 50));
        retries++;
    }
    
    try {
        fs.writeFileSync(lockFile, '1');
        
        const fileContent = fs.readFileSync(outputFile, 'utf8');
        let json = [];
        try {
            json = JSON.parse(fileContent);
        } catch (e) {
            json = [];
        }
        json = json.concat(data);
        fs.writeFileSync(outputFile, JSON.stringify(json, null, 2));
    } catch (err) {
        console.error('Error writing to JSON file:', err);
    } finally {
        if (fs.existsSync(lockFile)) {
            fs.unlinkSync(lockFile);
        }
    }
}

const getOptions = async (page, selector) => {
    return await page.$$eval(`${selector} option`, options => {
        return options
            .filter(option => option.value !== '0' && option.value !== '')
            .map(option => ({
                value: option.value,
                name: option.textContent.trim()
            }));
    });
};

const waitForOptions = async (page, selector) => {
    try {
        await page.waitForFunction((sel) => {
            const select = document.querySelector(sel);
            return select && select.options.length > 1;
        }, selector, { timeout: 30000 });
        return true;
    } catch (e) {
        throw e;
    }
};

// Process a single mandal
async function processMandal({ districtName, districtValue, mandalName, mandalValue, outputFile, mandalIndex, totalMandals, enableS3 }) {
    const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
    });

    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();

    const logPrefix = `[${districtName}][${mandalIndex}/${totalMandals}] ${mandalName}`;

    try {
        console.log(`${logPrefix}: 🔄 Starting...`);
        await page.goto('https://finalgprolls.tsec.gov.in/gpwardwisevoterlistrural1.do', {
            waitUntil: 'networkidle',
            timeout: 60000
        });

        await page.waitForSelector('#district_id', { timeout: 10000 });
        await page.selectOption('#district_id', districtValue);
        await waitForOptions(page, '#mandal_id');
        await page.selectOption('#mandal_id', mandalValue);

        await page.waitForLoadState('networkidle').catch(() => {});
        await page.waitForTimeout(2000);

        try {
            await waitForOptions(page, '#gp_id');
        } catch (e) {
            console.log(`${logPrefix}: ⚠️ No GPs found, skipping...`);
            await browser.close();
            return 0;
        }

        const gps = await getOptions(page, '#gp_id');
        console.log(`${logPrefix}: Found ${gps.length} GPs`);

        let totalVoters = 0;
        let previousCaptcha = null;

        for (let gpIndex = 0; gpIndex < gps.length; gpIndex++) {
            const gp = gps[gpIndex];
            await page.selectOption('#gp_id', gp.value);

            await page.waitForLoadState('networkidle').catch(() => {});
            await page.waitForTimeout(1000);

            await page.waitForSelector('#showCaptcha', { state: 'visible' });

            if (previousCaptcha) {
                try {
                    await page.waitForFunction((oldCaptcha) => {
                        const el = document.querySelector('#showCaptcha');
                        return el && el.textContent.trim() !== oldCaptcha;
                    }, previousCaptcha, { timeout: 5000 });
                } catch (e) {}
            }

            const captchaCode = await page.evaluate(() => {
                const el = document.querySelector('#showCaptcha');
                return el ? el.textContent.trim() : null;
            });

            if (!captchaCode) continue;
            previousCaptcha = captchaCode;

            await page.fill('#inputcaptcha', captchaCode);
            
            const getDataBtn = await page.$('.btn-danger');
            if (getDataBtn) {
                await getDataBtn.click();
            } else {
                continue;
            }

            try {
                await page.waitForSelector('table.entryclass', { timeout: 5000 });

                const wardRows = await page.$$('table.entryclass[border="1"] tbody tr');
                const dataRows = [];
                for (const row of wardRows) {
                    const className = await row.getAttribute('class');
                    if (className && (className.includes('tdodd') || className.includes('tdeven'))) {
                        dataRows.push(row);
                    }
                }

                for (const row of dataRows) {
                    const wardName = await row.$eval('td:nth-child(3)', el => el.textContent.trim());
                    const englishBtn = await row.$('input[value="Electoral Rolls"][onclick*="English"]');

                    if (englishBtn) {
                        const [popup] = await Promise.all([
                            page.waitForEvent('popup'),
                            englishBtn.click()
                        ]);

                        await popup.waitForLoadState();

                        try {
                            await popup.waitForSelector('table.bl.bb.br.bt', { timeout: 15000 });

                            const voters = await popup.$$eval('table.bl.bb.br.bt', (tables, { districtName, mandalName, gpName, wardName }) => {
                                return tables.map(table => {
                                    const rows = table.querySelectorAll('tr');
                                    if (rows.length < 6) return null;

                                    const clean = (text) => text ? text.replace(/:/g, '').trim() : '';

                                    const slNo = clean(rows[0].querySelector('td:nth-child(1)')?.textContent);
                                    const voterName = clean(rows[1].querySelector('td:nth-child(2)')?.textContent);

                                    const relationTypeRaw = rows[2].querySelector('td:nth-child(1)')?.textContent?.trim() || '';
                                    let relationType = 'Relation';
                                    if (relationTypeRaw.includes('Husband')) relationType = 'Husband';
                                    else if (relationTypeRaw.includes('Father')) relationType = 'Father';
                                    else if (relationTypeRaw.includes('Mother')) relationType = 'Mother';
                                    else if (relationTypeRaw.includes('Wife')) relationType = 'Wife';
                                    else if (relationTypeRaw.includes('Other')) relationType = 'Other';

                                    const relationName = clean(rows[2].querySelector('td:nth-child(2)')?.textContent);
                                    const ageSexText = rows[3].querySelector('td:nth-child(2)')?.textContent || '';
                                    const ageMatch = ageSexText.match(/:(\d+)/);
                                    const sexMatch = ageSexText.match(/Sex\s*:\s*:?([MF])/);

                                    return {
                                        district: districtName,
                                        mandal: mandalName,
                                        gp: gpName,
                                        ward: wardName,
                                        sl_no: slNo,
                                        voter_name: voterName,
                                        relation_type: relationType,
                                        relation_name: relationName,
                                        age: ageMatch ? ageMatch[1] : '',
                                        gender: sexMatch ? sexMatch[1] : '',
                                        door_no: clean(rows[4].querySelector('td:nth-child(2)')?.textContent),
                                        epic_no: clean(rows[5].querySelector('td:nth-child(2)')?.textContent)
                                    };
                                }).filter(v => v !== null);
                            }, { districtName, mandalName, gpName: gp.name, wardName });

                            if (voters.length > 0) {
                                await saveToJSON(outputFile, voters);
                                totalVoters += voters.length;
                            }
                        } catch (e) {}
                        
                        await popup.close();
                    }
                }
            } catch (e) {}

            // Upload to S3 after each GP
            if (enableS3 && uploadToS3 && totalVoters > 0) {
                try {
                    const s3Key = districtName.toLowerCase().replace(/\s+/g, '_');
                    await uploadToS3(s3Key, outputFile);
                } catch (e) {}
            }
        }

        console.log(`${logPrefix}: ✅ Done! (${totalVoters} voters)`);
        return totalVoters;

    } catch (error) {
        console.error(`${logPrefix}: ❌ Error: ${error.message}`);
        return 0;
    } finally {
        await browser.close();
    }
}

// Process mandals in parallel batches
async function processMandalBatch(mandals, config) {
    const results = await Promise.all(
        mandals.map((mandal, idx) => 
            processMandal({
                ...config,
                mandalName: mandal.name,
                mandalValue: mandal.value,
                mandalIndex: config.startIndex + idx + 1,
                totalMandals: config.totalMandals,
                enableS3: config.enableS3
            })
        )
    );
    return results.reduce((a, b) => a + b, 0);
}

async function runDistrictScraper({ districtName, outputFile, enableS3 = false }) {
    ensureOutputFile(outputFile);

    const startTime = Date.now();
    console.log(`\n[${districtName}] 🚀 Starting (${MANDALS_IN_PARALLEL} mandals parallel)${enableS3 ? ' [S3 enabled]' : ''}`);

    // First, get the list of mandals
    const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
    });

    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();

    let district = null;
    let mandals = [];

    try {
        await page.goto('https://finalgprolls.tsec.gov.in/gpwardwisevoterlistrural1.do', {
            waitUntil: 'networkidle',
            timeout: 60000
        });

        await page.waitForSelector('#district_id', { timeout: 10000 });
        let districts = await getOptions(page, '#district_id');

        districts = districts.filter(d => d.name.toLowerCase() === districtName.toLowerCase());
        if (districts.length === 0) {
            console.log(`[${districtName}] ⚠️ District not found`);
            await browser.close();
            return;
        }

        district = districts[0];
        await page.selectOption('#district_id', district.value);

        try {
            await waitForOptions(page, '#mandal_id');
        } catch (e) {
            console.log(`[${districtName}] ⚠️ No mandals found`);
            await browser.close();
            return;
        }

        mandals = await getOptions(page, '#mandal_id');
        console.log(`[${districtName}] 📋 Found ${mandals.length} mandals`);

    } catch (error) {
        console.error(`[${districtName}] ❌ Error:`, error.message);
        await browser.close();
        return;
    }

    await browser.close();

    // Process mandals in parallel batches
    let totalVoters = 0;
    
    for (let i = 0; i < mandals.length; i += MANDALS_IN_PARALLEL) {
        const batch = mandals.slice(i, i + MANDALS_IN_PARALLEL);
        const batchNum = Math.floor(i / MANDALS_IN_PARALLEL) + 1;
        const totalBatches = Math.ceil(mandals.length / MANDALS_IN_PARALLEL);
        
        console.log(`[${districtName}] 📦 Batch ${batchNum}/${totalBatches}`);
        
        const batchVoters = await processMandalBatch(batch, {
            districtName: district.name,
            districtValue: district.value,
            outputFile,
            startIndex: i,
            totalMandals: mandals.length,
            enableS3
        });
        
        totalVoters += batchVoters;
    }

    const duration = Math.round((Date.now() - startTime) / 1000 / 60);
    console.log(`[${districtName}] ✅ COMPLETED in ${duration} min (${totalVoters} voters)`);

    // Final S3 upload
    if (enableS3 && uploadToS3) {
        console.log(`[${districtName}] ☁️ Final S3 upload...`);
        try {
            const s3Key = districtName.toLowerCase().replace(/\s+/g, '_');
            await uploadToS3(s3Key, outputFile);
            console.log(`[${districtName}] ☁️ S3 upload complete!`);
        } catch (e) {
            console.error(`[${districtName}] ❌ S3 upload failed: ${e.message}`);
        }
    }
}

module.exports = runDistrictScraper;
