import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { fetchAuthSession } from 'aws-amplify/auth'
import { remove, uploadData } from 'aws-amplify/storage'
import { FileUp, Loader2, Trash2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { dataClient } from '@/lib/amplifyData'
import { reportCaught } from '@/lib/errorLog'
import {
  CLASS_LIBRARY_EMPTY_MESSAGE,
  canPublishClassLibrary,
  rowsForClassLibrary,
  rowsForPersonalMaterials,
} from '@/lib/classLibrary'
import { extractTextFromFile, isSupportedMaterial } from '@/lib/extractText'
import { listAllMaterials, listClassMaterials } from '@/lib/listAll'
import type { Schema } from '../../amplify/data/resource'

type Material = Schema['Material']['type']
type ClassMaterial = Schema['ClassMaterial']['type']

function formatBytes(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(value: string | null | undefined) {
  if (!value) return '—'
  try {
    return new Date(value).toLocaleString()
  } catch {
    return value
  }
}

export function MaterialsPage() {
  const [searchParams] = useSearchParams()
  const highlightFile = (searchParams.get('file') ?? '').trim().toLowerCase()
  const [materials, setMaterials] = useState<Material[]>([])
  const [classMaterials, setClassMaterials] = useState<ClassMaterial[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [canPublish, setCanPublish] = useState(false)

  const sortedPersonal = useMemo(() => {
    const rows = rowsForPersonalMaterials(materials)
    if (!highlightFile) return rows
    return rows.sort((a, b) => {
      const aHit = (a.filename ?? '').toLowerCase().includes(highlightFile) ? 0 : 1
      const bHit = (b.filename ?? '').toLowerCase().includes(highlightFile) ? 0 : 1
      return aHit - bHit
    })
  }, [materials, highlightFile])

  const sortedClass = useMemo(() => {
    const rows = rowsForClassLibrary(classMaterials)
    if (!highlightFile) return rows
    return rows.sort((a, b) => {
      const aHit = (a.filename ?? '').toLowerCase().includes(highlightFile) ? 0 : 1
      const bHit = (b.filename ?? '').toLowerCase().includes(highlightFile) ? 0 : 1
      return aHit - bHit
    })
  }, [classMaterials, highlightFile])

  const loadMaterials = useCallback(async () => {
    setError(null)
    try {
      const session = await fetchAuthSession()
      setCanPublish(
        canPublishClassLibrary({
          claims: (session.tokens?.accessToken?.payload ?? null) as Record<
            string,
            unknown
          > | null,
        }),
      )
      const [personal, shared] = await Promise.all([
        listAllMaterials(),
        listClassMaterials(),
      ])
      setMaterials(
        [...personal].sort((a, b) =>
          (b.uploadedAt ?? '').localeCompare(a.uploadedAt ?? ''),
        ),
      )
      setClassMaterials(
        [...shared].sort((a, b) =>
          (b.uploadedAt ?? '').localeCompare(a.uploadedAt ?? ''),
        ),
      )
    } catch (err) {
      reportCaught('materials.load', err)
      setError(err instanceof Error ? err.message : 'Failed to load materials')
      setCanPublish(false)
      setMaterials([])
      setClassMaterials([])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadMaterials()
  }, [loadMaterials])

  async function onFileChange(
    event: ChangeEvent<HTMLInputElement>,
    destination: 'personal' | 'class',
  ) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setSuccess(null)
    setError(null)

    if (destination === 'class' && !canPublish) {
      setError('Only instructors and teaching assistants can publish class materials.')
      return
    }

    if (!isSupportedMaterial(file)) {
      setError('Only PDF and DOCX files are supported.')
      return
    }
    if (file.size > 15 * 1024 * 1024) {
      setError('File is too large (max 15 MB for v1).')
      return
    }

    setUploading(true)
    try {
      const session = await fetchAuthSession()
      const publishing = canPublishClassLibrary({
        claims: (session.tokens?.accessToken?.payload ?? null) as Record<
          string,
          unknown
        > | null,
      })
      if (destination === 'class' && !publishing) {
        throw new Error(
          'Only instructors and teaching assistants can publish class materials.',
        )
      }
      const identityId = session.identityId
      if (!identityId) {
        throw new Error('Missing identity. Sign out and sign in again.')
      }

      const safeName = file.name.replace(/[^\w.\- ()]+/g, '_')
      const prefix = destination === 'class' ? 'class-library' : 'private/materials'
      const objectKey = `${prefix}/${identityId}/${crypto.randomUUID()}-${safeName}`

      await uploadData({
        path: objectKey,
        data: file,
        options: {
          contentType: file.type || 'application/octet-stream',
        },
      }).result

      let extractedText: string | undefined
      let extractStatus: 'ready' | 'failed' = 'ready'
      let extractError: string | undefined
      try {
        extractedText = await extractTextFromFile(file)
        if (!extractedText.trim()) {
          extractStatus = 'failed'
          extractError = 'No extractable text found (scanned PDF?).'
          extractedText = undefined
        }
      } catch (extractErr) {
        extractStatus = 'failed'
        extractError =
          extractErr instanceof Error
            ? extractErr.message
            : 'Text extraction failed'
      }

      const payload = {
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        s3Key: objectKey,
        extractedText,
        extractStatus,
        extractError,
        uploadedAt: new Date().toISOString(),
      }
      const { errors } =
        destination === 'class'
          ? await dataClient.models.ClassMaterial.create(payload)
          : await dataClient.models.Material.create(payload)

      if (errors?.length) {
        throw new Error(errors.map((e) => e.message).join('; '))
      }

      setSuccess(
        destination === 'class'
          ? extractStatus === 'ready'
            ? `Published “${file.name}” to the class library.`
            : `Published “${file.name}” to the class library, but text extraction failed.`
          : extractStatus === 'ready'
            ? `Uploaded “${file.name}” and extracted text for study context.`
            : `Uploaded “${file.name}”, but text extraction failed. You can still keep the file.`,
      )
      await loadMaterials()
    } catch (err) {
      reportCaught('materials.upload', err)
      setError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  async function onDelete(material: Material) {
    setError(null)
    setSuccess(null)
    try {
      if (material.s3Key) {
        try {
          await remove({ path: material.s3Key })
        } catch {
          // File may already be gone; still remove metadata.
        }
      }
      if (material.id) {
        const { errors } = await dataClient.models.Material.delete({
          id: material.id,
        })
        if (errors?.length) {
          throw new Error(errors.map((e) => e.message).join('; '))
        }
      }
      setSuccess(`Removed “${material.filename}”.`)
      await loadMaterials()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  async function onDeleteClass(material: ClassMaterial) {
    setError(null)
    setSuccess(null)
    try {
      const session = await fetchAuthSession()
      if (
        !canPublishClassLibrary({
          claims: (session.tokens?.accessToken?.payload ?? null) as Record<
            string,
            unknown
          > | null,
        })
      ) {
        throw new Error(
          'Only instructors and teaching assistants can remove class materials.',
        )
      }
      if (material.s3Key) {
        try {
          await remove({ path: material.s3Key })
        } catch {
          // File may already be gone; still remove metadata.
        }
      }
      if (material.id) {
        const { errors } = await dataClient.models.ClassMaterial.delete({
          id: material.id,
        })
        if (errors?.length) {
          throw new Error(errors.map((e) => e.message).join('; '))
        }
      }
      setSuccess(`Removed “${material.filename}” from the class library.`)
      await loadMaterials()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Materials</h1>
        <p className="text-muted-foreground text-sm">
          Class textbook library is shared with signed-in classmates. Your own
          uploads stay private and also feed practice/tutor context.
        </p>
        {highlightFile ? (
          <p className="text-muted-foreground mt-2 text-xs">
            Highlighting Tutor citation match for{' '}
            <span className="text-foreground font-medium">{highlightFile}</span>
          </p>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Class library</CardTitle>
          <CardDescription>
            Shared course materials. Students can read them. Only instructors
            and teaching assistants can add materials here.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {canPublish ? (
            <label className="border-border hover:bg-muted/40 mb-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 py-8 text-center">
              {uploading ? (
                <Loader2 className="text-muted-foreground size-6 animate-spin" />
              ) : (
                <FileUp className="text-muted-foreground size-6" />
              )}
              <span className="text-sm font-medium">
                {uploading ? 'Publishing…' : 'Add materials for the class'}
              </span>
              <span className="text-muted-foreground text-xs">
                PDF or DOCX. Students can read it. Private uploads stay below.
              </span>
              <input
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="sr-only"
                disabled={uploading}
                onChange={(e) => {
                  void onFileChange(e, 'class')
                }}
              />
            </label>
          ) : null}
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : sortedClass.length === 0 ? (
            <p className="text-muted-foreground text-sm">{CLASS_LIBRARY_EMPTY_MESSAGE}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Uploaded</TableHead>
                  <TableHead>Text</TableHead>
                  {canPublish ? <TableHead className="w-12" /> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedClass.map((material) => {
                  const hit =
                    highlightFile &&
                    (material.filename ?? '')
                      .toLowerCase()
                      .includes(highlightFile)
                  return (
                  <TableRow
                    key={material.id}
                    className={hit ? 'bg-muted/60' : undefined}
                  >
                    <TableCell className="max-w-[14rem] truncate font-medium">
                      {material.filename}
                      {hit ? (
                        <Badge className="ml-2" variant="secondary">
                          Cited
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>{formatBytes(material.sizeBytes ?? 0)}</TableCell>
                    <TableCell>{formatDate(material.uploadedAt)}</TableCell>
                    <TableCell>
                      {material.extractStatus === 'ready' ? (
                        <Badge variant="secondary">Ready</Badge>
                      ) : material.extractStatus === 'failed' ? (
                        <Badge variant="destructive">Failed</Badge>
                      ) : (
                        <Badge variant="outline">Pending</Badge>
                      )}
                    </TableCell>
                    {canPublish ? (
                      <TableCell>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove ${material.filename} from the class library`}
                          onClick={() => {
                            void onDeleteClass(material)
                          }}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Upload</CardTitle>
          <CardDescription>
            PDF or DOCX, up to 15 MB. Text is extracted in the browser (no OCR).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <label className="border-border hover:bg-muted/40 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center">
            {uploading ? (
              <Loader2 className="text-muted-foreground size-8 animate-spin" />
            ) : (
              <FileUp className="text-muted-foreground size-8" />
            )}
            <span className="text-sm font-medium">
              {uploading ? 'Uploading…' : 'Choose a PDF or DOCX'}
            </span>
            <span className="text-muted-foreground text-xs">
              Stored under your private S3 prefix
            </span>
            <input
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => {
                void onFileChange(e, 'personal')
              }}
            />
          </label>
        </CardContent>
      </Card>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {success ? (
        <Alert>
          <AlertTitle>Success</AlertTitle>
          <AlertDescription>{success}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Your materials</CardTitle>
          <CardDescription>
            Only you can see these. Isolation uses Cognito ownership + private
            S3 prefixes.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : sortedPersonal.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No materials yet. Upload a syllabus or chapter PDF to get
              started.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Uploaded</TableHead>
                  <TableHead>Text</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedPersonal.map((material) => {
                  const hit =
                    highlightFile &&
                    (material.filename ?? '')
                      .toLowerCase()
                      .includes(highlightFile)
                  return (
                  <TableRow
                    key={material.id}
                    className={hit ? 'bg-muted/60' : undefined}
                  >
                    <TableCell className="max-w-[14rem] truncate font-medium">
                      {material.filename}
                      {hit ? (
                        <Badge className="ml-2" variant="secondary">
                          Cited
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>{formatBytes(material.sizeBytes ?? 0)}</TableCell>
                    <TableCell>{formatDate(material.uploadedAt)}</TableCell>
                    <TableCell>
                      {material.extractStatus === 'ready' ? (
                        <Badge variant="secondary">Ready</Badge>
                      ) : material.extractStatus === 'failed' ? (
                        <Badge variant="destructive">Failed</Badge>
                      ) : (
                        <Badge variant="outline">Pending</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${material.filename}`}
                        onClick={() => {
                          void onDelete(material)
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
