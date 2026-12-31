import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { dataClient } from '@/lib/amplifyData'

export function ReportQuestionButton({
  itemId,
  permanentLabel,
  drawToken,
}: {
  itemId: string
  permanentLabel?: string
  drawToken?: string | null
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'error'>('idle')
  const bankItem = itemId.includes(':')

  if (!bankItem || !drawToken) return null

  async function report() {
    setState('busy')
    try {
      const { errors } = await dataClient.mutations.reportBankItem({
        itemId,
        drawToken: drawToken as string,
        ...(permanentLabel ? { permanentLabel } : {}),
      })
      if (errors?.length) {
        throw new Error(errors.map((item) => item.message).join('; '))
      }
      setState('sent')
    } catch {
      setState('error')
    }
  }

  if (state === 'sent') {
    return (
      <p className="text-muted-foreground text-xs">
        Reported{permanentLabel ? ` ${permanentLabel}` : ''}. Staff can review
        this item.
      </p>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={state === 'busy'}
        onClick={() => void report()}
      >
        Report this question
      </Button>
      {state === 'error' ? (
        <p className="text-destructive text-xs">Could not send the report.</p>
      ) : null}
    </div>
  )
}
