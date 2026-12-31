import { Fragment } from 'react'
import { fencedParts } from '../../shared/weeklyQuiz/fencedText.ts'

/**
 * Quiz text as it was written: line breaks are kept and fenced code is shown as code.
 * It renders phrasing elements only, so it can sit inside a heading, a paragraph, or a button.
 */
export function QuizText({ text }: { text: string }) {
  return (
    <span className="min-w-0 whitespace-pre-wrap">
      {fencedParts(text).map((part, index) =>
        part.code ? (
          <code
            key={index}
            className="bg-muted text-foreground my-2 block overflow-x-auto rounded-md p-3 text-left font-mono text-sm font-normal whitespace-pre"
          >
            {part.text}
          </code>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </span>
  )
}
