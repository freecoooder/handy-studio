import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-6 py-16">
      <div className="space-y-2">
        <Badge variant="success">HANDY M0 · Golden Baseline</Badge>
        <h1 className="text-3xl font-semibold tracking-tight">HANDY 黄金全栈脚手架就绪</h1>
        <p className="text-sm text-muted-foreground">
          Next.js App Router + TypeScript + Tailwind + shadcn 风格原语 + SQLite/Prisma + Vitest + Playwright。
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>运行时健康基线</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>数据库健康检查端点：<code className="rounded bg-muted px-1.5 py-0.5">/api/health</code></p>
          <p>所有业务需求将基于本模板在隔离任务目录中增量构建，并通过确定性硬门禁验收。</p>
        </CardContent>
      </Card>
    </main>
  );
}
