const { PrismaClient } = require('./rsg-app-backend/node_modules/@prisma/client');

async function testConn() {
  const urls = [
    'mysql://rsg_user:rsg_pass_2026@127.0.0.1:3306/rsg_db',
    'mysql://root:@127.0.0.1:3306/rsg_db',
    'mysql://root:root@127.0.0.1:3306/rsg_db',
    'mysql://root:password@127.0.0.1:3306/rsg_db',
    'mysql://root:admin@127.0.0.1:3306/rsg_db',
    'mysql://rsg_user:rsg_pass_2026@127.0.0.1:3307/rsg_db',
  ];

  for (const url of urls) {
    const p = new PrismaClient({ datasources: { db: { url } } });
    try {
      await p.$connect();
      console.log('SUCCESS with URL:', url);
      await p.$disconnect();
      return;
    } catch (e) {
      console.log('Failed URL:', url, '->', e.message?.slice(0, 80));
      await p.$disconnect();
    }
  }
}

testConn();
