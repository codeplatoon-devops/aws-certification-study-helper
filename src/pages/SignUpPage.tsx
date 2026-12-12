import { Link } from 'react-router-dom'
import { ThemeToggle } from '@/components/ThemeToggle'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

/** Public self-signup is off. Students enter through Identity Center. */
export function SignUpPage() {
  return (
    <div className="relative flex min-h-svh items-center justify-center p-6">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Sign-up is closed</CardTitle>
          <CardDescription>
            Foxtrot students sign in with the Code Platoon AWS account assigned
            for this course.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-sm">
            A new account is not created from this page.
          </p>
        </CardContent>
        <CardFooter>
          <Link className="text-foreground text-sm underline" to="/login">
            Back to sign in
          </Link>
        </CardFooter>
      </Card>
    </div>
  )
}
