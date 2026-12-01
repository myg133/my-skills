/**
 * 种子数据。字段用 DTO 形状（不是领域模型），
 * 这样 MSW 返回的就是"真实后端会返回的东西"，
 * 一旦 adapter 写错，开发期就能暴露。
 */
import type { UserDTO } from '@/lib/api/adapter';

const planNames = ['Alex Chen', 'Bea Ortiz', 'Chen Yu', 'Dana Kim', 'Eli Novak'];

export const db: { users: UserDTO[] } = {
  users: planNames.map((name, i) => ({
    user_id: `u_${i + 1}`,
    user_name: name,
    email_address: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
    avatar: i % 3 === 0 ? null : `https://i.pravatar.cc/80?img=${i + 1}`,
    plan_type: i % 4 === 0 ? 2 : 1,
  })),
};
