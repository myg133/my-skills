// 反面教材：被"规范化"的搬运。AI 常产出这种代码。
// 看起来更整洁，实际每一处任意值都被改过。
import { api } from '@/lib/api/client';
import { Card, Button } from '@/components/ui';

export function UserCard({ user }: { user: User }) {
  return (
    <Card id="user-card" className="w-80 rounded-lg border border-gray-200 bg-white p-3 shadow-sm transition-shadow duration-200 hover:shadow-md">
      <div className="flex items-center gap-3">
        <img className="size-13 rounded-full object-cover" src={user.avatarUrl} alt="" />
        <div className="flex flex-col gap-1">
          <span className="text-base font-semibold text-gray-900">{user.name}</span>
          <span className="text-sm text-gray-500">{user.email}</span>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between">
        <span className="rounded bg-blue-50 px-2 py-1 text-xs font-medium text-blue-600">
          Pro
        </span>
        <Button className="rounded bg-neutral-900 px-3 py-2 text-sm text-white transition-colors duration-150 hover:bg-neutral-700">
          Message
        </Button>
      </div>
    </Card>
  );
}
