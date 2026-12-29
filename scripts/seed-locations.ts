
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { parse } from 'csv-parse/sync';

import connectDB from '../src/lib/db';
import State from '../src/models/State';
import District from '../src/models/District';
import City from '../src/models/City';

type LocationRow = {
  stateCode: string;
  stateNameEnglish: string;
  districtCode: string;
  districtNameEnglish: string;
  subdistrictCode: string;
  subdistrictNameEnglish: string;
  villageCode: string;
  villageNameEnglish: string;
  pincode: string;
};

const ALLOWED_STATES = new Set([
  'Tamil Nadu',
  'Kerala',
  'Telangana',
  'Madhya Pradesh',
  'Maharashtra',
]);

const DATA_DIR = path.join(process.cwd(), 'data');
const BATCH_SIZE = 500;

function clean(value: unknown): string {
  return String(value ?? '').trim();
}

async function seedLocations() {
  await connectDB();

  console.log('\nStarting location database seeding...\n');

  if (!fs.existsSync(DATA_DIR)) {
    throw new Error(`Data folder not found: ${DATA_DIR}`);
  }

  const files = fs.readdirSync(DATA_DIR)
    .filter((file) => file.toLowerCase().endsWith('.csv'));

  if (files.length === 0) {
    throw new Error('No CSV files found inside the data folder.');
  }

  const allRows: LocationRow[] = [];

  for (const file of files) {
    const filePath = path.join(DATA_DIR, file);
    const content = fs.readFileSync(filePath, 'utf8');

    const rows = parse(content, {
      columns: true,
      skip_empty_lines: true,
      bom: true,
      trim: true,
    }) as LocationRow[];

    const matchingRows = rows.filter((row) =>
      ALLOWED_STATES.has(clean(row.stateNameEnglish))
    );

    if (matchingRows.length > 0) {
      console.log(
        `Found ${matchingRows.length} records for ${clean(matchingRows[0].stateNameEnglish)}`
      );
      allRows.push(...matchingRows);
    } else {
      console.log(`Skipping ${file} (not one of the selected states)`);
    }
  }

  if (allRows.length === 0) {
    throw new Error('No matching location records found in the CSV files.');
  }

  const stateGroups = new Map<string, LocationRow[]>();

  for (const row of allRows) {
    const stateName = clean(row.stateNameEnglish);

    if (!stateGroups.has(stateName)) {
      stateGroups.set(stateName, []);
    }

    stateGroups.get(stateName)!.push(row);
  }

  let totalStates = 0;
  let totalDistricts = 0;
  let totalCities = 0;

  for (const [stateName, rows] of stateGroups) {
    const stateCode = clean(rows[0].stateCode);

    const state = await State.findOneAndUpdate(
      { name: stateName },
      {
        $setOnInsert: {
          name: stateName,
          code: stateCode,
        },
      },
      {
        upsert: true,
        new: true,
        collation: { locale: 'en', strength: 2 },
      }
    );

    totalStates++;

    console.log(`\nState: ${stateName}`);

    const districtNames = [
      ...new Set(
        rows
          .map((row) => clean(row.districtNameEnglish))
          .filter(Boolean)
      ),
    ];

    for (const districtName of districtNames) {
      const district = await District.findOneAndUpdate(
        {
          state: state._id,
          name: districtName,
        },
        {
          $setOnInsert: {
            name: districtName,
            state: state._id,
          },
        },
        {
          upsert: true,
          new: true,
          collation: { locale: 'en', strength: 2 },
        }
      );

      totalDistricts++;

      const villageNames = [
        ...new Set(
          rows
            .filter(
              (row) =>
                clean(row.districtNameEnglish).toLowerCase() ===
                districtName.toLowerCase()
            )
            .map((row) => clean(row.villageNameEnglish))
            .filter(Boolean)
        ),
      ];

      for (let i = 0; i < villageNames.length; i += BATCH_SIZE) {
        const batch = villageNames.slice(i, i + BATCH_SIZE);

        const operations = batch.map((villageName) => ({
          updateOne: {
            filter: {
              district: district._id,
              name: villageName,
            },
            update: {
              $setOnInsert: {
                name: villageName,
                district: district._id,
                state: state._id,
              },
            },
            upsert: true,
            collation: { locale: 'en', strength: 2 },
          },
        }));

        await City.bulkWrite(operations, { ordered: false });
        totalCities += batch.length;
      }

      console.log(
        `  ${districtName}: ${villageNames.length} village names processed`
      );
    }
  }

  console.log('\n================================');
  console.log('LOCATION SEEDING COMPLETED');
  console.log('================================');
  console.log(`States processed: ${totalStates}`);
  console.log(`Districts processed: ${totalDistricts}`);
  console.log(`Village names processed: ${totalCities}`);
  console.log('Andhra Pradesh was excluded.');
}

seedLocations()
  .catch((error) => {
    console.error('\nLOCATION SEEDING FAILED:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
