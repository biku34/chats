// Creates local env files with random JWT secrets. Existing files are left untouched.
import { existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const secret = () => randomBytes(48).toString('hex');
const files = {
  'apps/api/.env': `NODE_ENV=development
PORT=4000
MONGODB_URI=mongodb://127.0.0.1:27017/chats
JWT_SECRET=${secret()}
JWT_REFRESH_SECRET=${secret()}
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
CLIENT_URL=http://localhost:3000
`,
  'apps/web/.env.local': `NEXT_PUBLIC_API_URL=http://localhost:4000
NEXT_PUBLIC_SOCKET_URL=http://localhost:4000
`,
};
for (const [path, body] of Object.entries(files)) {
  if (existsSync(path)) console.log(`kept    ${path}`);
  else {
    writeFileSync(path, body);
    console.log(`created ${path}`);
  }
}
