// Creates .env.local with random secrets. An existing file is left untouched.
import { existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const secret = () => randomBytes(48).toString('hex');
const path = '.env.local';

if (existsSync(path)) console.log(`kept    ${path}`);
else {
  writeFileSync(
    path,
    `MONGODB_URI=mongodb://127.0.0.1:27017/chats
JWT_SECRET=${secret()}
JWT_REFRESH_SECRET=${secret()}
CRON_SECRET=${secret()}
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
APP_URL=http://localhost:3000
`,
  );
  console.log(`created ${path}`);
}
