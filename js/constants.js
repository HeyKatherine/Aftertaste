const Constants = {
  RATINGS: ['必回访', '不错', '一般', '踩雷'],
  // 这些评级不会被回味提醒催着再去；踩雷的还会从找店和帮我选里排除
  NO_REVISIT_RATINGS: ['一般', '踩雷'],
  SCENES: ['朋友聚餐', '带爸妈', '情侣约会', '一人食', '商务宴请', '家庭聚会'],
  CUISINES: [
    '粤菜', '西餐', '日料', '韩料', '烧烤', '东南亚菜', '火锅',
    '酒吧', '甜点', '咖啡茶饮', '川菜湘菜', '轻食快餐', '其他',
  ],
  DEFAULT_REVISIT_DAYS: 90,
  DEFAULT_SHOP_DECAY_DAYS: 60,
  DEFAULT_WISH_DECAY_DAYS: 90,
  DEFAULT_BACKUP_DAYS: 14,
};
