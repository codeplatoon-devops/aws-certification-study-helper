import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

export function PermanentQuestionBadge({
  label,
  className,
}: {
  label: string | undefined | null
  className?: string
}) {
  if (!label?.trim()) return null
  return (
    <Badge
      variant="outline"
      className={cn(
        'font-mono text-xs tracking-tight text-muted-foreground',
        className,
      )}
      title="Permanent question number (for citations and review)"
    >
      {label}
    </Badge>
  )
}