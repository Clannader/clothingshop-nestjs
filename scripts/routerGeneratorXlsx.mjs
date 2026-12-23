// routerGeneratorXlsx.mjs — 读取根目录 router.json 生成 路由汇总表.xlsx（原文件注释逐字保留）
// 用法: 在项目根目录运行 node scripts/routerGeneratorXlsx.mjs（xlsx 输出到当前工作目录）
import routerJson from '../router.json' with { type: 'json' };
import xlsx from 'xlsx';
import fs from 'node:fs';

const data = [];
// data.push(['路由地址', '匹配正则'])// 表头
data.push(['路由地址']); // 表头
// const reg = new RegExp('^\/(token|room).*')
routerJson.forEach((r) => {
  // data.push([c.orgPath, c.regexp])
  data.push([r.orgPath]);
});

const ws = xlsx.utils.aoa_to_sheet(data);
ws['!cols'] = [
  {
    wpx: 350, // 路由地址
  },
  // ,
  // {
  //   wpx: 350 // 匹配正则
  // }
];
const wb = xlsx.utils.book_new();
xlsx.utils.book_append_sheet(wb, ws, 'SheetJS');
const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
fs.writeFileSync('路由汇总表.xlsx', buffer);
