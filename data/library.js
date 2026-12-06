// 书库登记表：每本书一项。加新书 = 在这里加一项 + 放好 data/books/<id>/ 和 pages/<id>/。
window.LIBRARY = {
  name: "文献书库",
  version: "20261205",
  books: [
    {
      id: "sgn",
      catalog: "data/books/sgn/catalog.js?v=20261206proofx33",
      textRevisions: { 1: "20261206proofx33", 2: "20261206proofx30", 3: "20261206proofx33", 4: "20261206proofx38", 5: "20261206proofx33", 6: "20261206proofx37", 7: "20261206proofx27", 8: "20261206proofx32", 9: "20261206proofx29", 10: "20261206proofx26", 11: "20261206proofx29", 12: "20261206proofx31", 13: "20261206proofx28", 14: "20261206proofx37" },
      cover: "pages/sgn/cover/v{vv}.webp",   // 每卷封面（可省略，省略则显示书脊色块）
      editor: "《红色档案——延安时期文献档案汇编》编委会",
      place: "西安",
      desc: "收录1937年9月至1950年1月以陕甘宁边区政府名义形成的重要文电，按时间顺序分14卷编排，文件全文收录。"
    }
  ]
};