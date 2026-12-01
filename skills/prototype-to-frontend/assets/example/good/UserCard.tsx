// 正确搬运：className 与原型逐字符一致
import { api } from '@/lib/api/client';

type User = { id: string; name: string; email: string; plan: 'free' | 'pro' };

export function UserCard({ user }: { user: User }) {
  return (
    <div
      id="user-card"
      className="w-[347px] rounded-lg border border-[#e5e5e5] bg-white p-[13px] shadow-sm transition-all duration-200 hover:shadow-md"
    >
      <div className="flex items-center gap-[13px]">
        <img
          className="h-[52px] w-[52px] rounded-full object-cover"
          src="https://i.pravatar.cc/80?img=1"
          alt=""
        />
        <div className="flex flex-col gap-[3px]">
          <span className="text-[15px] font-semibold text-[#1a1a1a]">{user.name}</span>
          <span className="text-[13px] text-[#8a8a8a]">{user.email}</span>
        </div>
      </div>
      <div className="mt-[13px] flex items-center justify-between">
        <span className="rounded-[4px] bg-[#f0f5ff] px-[8px] py-[3px] text-[11px] font-medium text-[#2563eb]">
          {user.plan === 'pro' ? 'Pro' : 'Free'}
        </span>
        <button className="rounded-[4px] bg-[#111] px-[13px] py-[7px] text-[13px] text-white transition-colors duration-150 hover:bg-[#333]">
          Message
        </button>
      </div>
    </div>
  );
}
