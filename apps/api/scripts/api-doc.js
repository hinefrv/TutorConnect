// Writes docs/api.md from the running API: node scripts/api-doc.js [base-url]
const { writeFileSync } = require('fs');
const { join } = require('path');

const base = process.argv[2] ?? 'http://localhost:3001/api/v1';

fetch(`${base}/docs/openapi.json`)
  .then((response) => response.json())
  .then(({ paths }) => {
    const groups = new Map();
    for (const [path, operations] of Object.entries(paths)) {
      for (const [method, operation] of Object.entries(operations)) {
        const rows = groups.get(operation.tags[0]) ?? [];
        rows.push(
          `| ${method.toUpperCase()} | \`${path}\` | ${operation['x-access']} | ${operation['x-rate-limited'] ? 'có' : ''} |`,
        );
        groups.set(operation.tags[0], rows);
      }
    }
    const count = [...groups.values()].reduce((sum, rows) => sum + rows.length, 0);
    const body = [...groups.keys()]
      .sort()
      .map((tag) =>
        [`## ${tag}`, '', '| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |', '|---|---|---|---|', ...groups.get(tag).sort(), ''].join('\n'),
      )
      .join('\n');
    writeFileSync(
      join(__dirname, '../../../docs/api.md'),
      `# API TutorConnect\n\n${count} route, tiền tố \`/api/v1\`. Sinh tự động bằng \`node apps/api/scripts/api-doc.js\`, đừng sửa tay.\nBản máy đọc: \`GET /api/v1/docs/openapi.json\`.\n\n"Ai gọi được" là lớp kiểm tra ở cổng; quyền trên từng bản ghi (chủ sở hữu, quyền gia đình) được kiểm tra trong service, xem \`docs/permissions.md\`.\n\n${body}`,
    );
    console.log(`docs/api.md: ${count} routes`);
  });
