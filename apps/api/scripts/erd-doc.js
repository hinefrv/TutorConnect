// Writes docs/erd.md from the Prisma schema: node scripts/erd-doc.js
const { readFileSync, writeFileSync } = require('fs');
const { join } = require('path');

const schema = readFileSync(join(__dirname, '../prisma/schema.prisma'), 'utf8');
const models = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map(([, name, body]) => ({
  name,
  lines: body.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('//') && !line.startsWith('@@')),
}));
const names = new Set(models.map((model) => model.name));

const relations = [];
const entities = models.map(({ name, lines }) => {
  const fields = [];
  for (const line of lines) {
    const [field, type] = line.split(/\s+/);
    const target = type.replace(/[?[\]]/g, '');
    if (names.has(target)) {
      const keys = /@relation\([^)]*fields: \[([^\]]+)\]/.exec(line)?.[1].split(',').map((key) => key.trim());
      if (!keys) continue;
      // A unique foreign key makes it one-to-one.
      const single = keys.length === 1 && lines.some((other) => other.startsWith(`${keys[0]} `) && /@unique|@id/.test(other));
      const parent = type.endsWith('?') ? '|o' : '||';
      relations.push(`  ${target} ${parent}--${single ? 'o|' : 'o{'} ${name} : "${field}"`);
      continue;
    }
    const mark = line.includes('@id') ? ' PK' : lines.some((other) => new RegExp(`fields: \\[[^\\]]*\\b${field}\\b`).test(other)) ? ' FK' : line.includes('@unique') ? ' UK' : '';
    if (mark) fields.push(`    ${target} ${field}${mark}`);
    else if (field === 'status' || field === 'role') fields.push(`    ${target} ${field}`);
  }
  return `  ${name} {\n${fields.join('\n')}\n  }`;
});

writeFileSync(
  join(__dirname, '../../../docs/erd.md'),
  `# ERD TutorConnect\n\n${models.length} bảng. Sinh từ \`apps/api/prisma/schema.prisma\` bằng \`node apps/api/scripts/erd-doc.js\`, đừng sửa tay. Sơ đồ chỉ liệt kê khoá, trạng thái và vai trò; cột đầy đủ xem trong schema.\n\n\`\`\`mermaid\nerDiagram\n${relations.join('\n')}\n${entities.join('\n')}\n\`\`\`\n`,
);
console.log(`docs/erd.md: ${models.length} models, ${relations.length} relations`);
