import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { GenerationRun, Project } from '../types'
import {
    ArrowBigDownDashIcon,
    EyeIcon,
    EyeOffIcon,
    FullscreenIcon,
    Loader2Icon,
    MessageSquareIcon,
    SaveIcon,
    XIcon,
} from 'lucide-react'
import Sidebar from '../components/Sidebar'
import ProjectPreview, { type ProjectPreviewRef } from '../components/ProjectPreview'
import PreviewToolbar from '../components/PreviewToolbar'
import type { PreviewViewportState } from '@/lib/viewport'
import api from '@/configs/axios'
import { authClient } from '@/lib/auth-client'
import { toast } from 'sonner'
import { getErrorMessage } from '@/lib/errorUtils'
import { dummyProjects } from '../assets/assets'

const Projects = () => {

    const { projectId } = useParams()
    const navigate = useNavigate()
    const { data: session, isPending } = authClient.useSession()

    const localProject = dummyProjects.find((item) => item.id === projectId)
    const [project, setProject] = useState<Project | null>(localProject ?? null)
    const [loading, setLoading] = useState(!localProject)
    const [isGenerating, setIsGenerating] = useState(localProject ? !localProject.current_code : true)
    const [viewport, setViewport] = useState<PreviewViewportState>({
        preset: 'desktop',
        customWidth: 1024,
        zoom: 1,
        fitToScreen: false,
    })
    const [effectiveScale, setEffectiveScale] = useState(1)
    const [isMenuOpen, setIsMenuOpen] = useState(false)
    const [isSaving, setIsSaving] = useState(false)
    const [generationRun, setGenerationRun] = useState<GenerationRun | null>(null)
    const [isRetryingGeneration, setIsRetryingGeneration] = useState(false)

    const previewRef = useRef<ProjectPreviewRef>(null)

    const fetchLatestGeneration = useCallback(async () => {
        if (!projectId) return null
        try {
            const { data } = await api.get(`/api/v2/generation/projects/${projectId}/latest`)
            if (data.run) {
                setGenerationRun(data.run)
                if (data.run.status === 'pending' || data.run.status === 'running') {
                    setIsGenerating(true)
                } else if (data.run.status === 'failed') {
                    setIsGenerating(false)
                }
            }
            return data.run as GenerationRun | null
        } catch {
            return null
        }
    }, [projectId])

    const handleRetryGeneration = async () => {
        if (!generationRun) return
        setIsRetryingGeneration(true)
        try {
            const idempotencyKey = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `retry-${Date.now()}`
            const { data } = await api.post(`/api/v2/generation/${generationRun.id}/retry`, { idempotencyKey })
            setGenerationRun(data.run)
            setIsGenerating(true)
            toast.success('Retrying website generation...')
        } catch (error: unknown) {
            const err = error as { response?: { data?: { message?: string } }; message?: string }
            toast.error(err?.response?.data?.message || err?.message || 'Retry failed')
        } finally {
            setIsRetryingGeneration(false)
        }
    }

    const fetchProject = useCallback(async () => {
        try {
            const { data } = await api.get(`/api/user/project/${projectId}`)
            setProject(data.project)
            setLoading(false)

            if (data.project.current_code) {
                // Code generated successfully
                setIsGenerating(false)
            } else {
                // Check if generation failed by looking at the last assistant message
                const conversations: { role: string; content: string }[] = data.project.conversation ?? []
                const lastAssistant = [...conversations].reverse().find(m => m.role === 'assistant')
                const failed = lastAssistant?.content?.toLowerCase().includes('unable to generate')
                if (failed) {
                    setIsGenerating(false)
                } else {
                    setIsGenerating(true)
                }
            }
        } catch (error: unknown) {
            toast.error(getErrorMessage(error))
            console.log(error)
        }
    }, [projectId])
        

    const saveProject = async () => {
        if (!previewRef.current) return
        const code = await previewRef.current.getCode()
        if (!code) return
        setIsSaving(true)
        try {
            const { data } = await api.put(`/api/project/save/${projectId}`, { code })
            toast.success(data.message)
        } catch (error: unknown) {
            toast.error(getErrorMessage(error))
            console.log(error)
        } finally {
            setIsSaving(false)
        }
    }

    // download code (index.html)
    const downloadCode = async () => {
        const code = (await previewRef.current?.getCode()) || project?.current_code
        if (!code) {
            if (isGenerating) {
                return
            }
            return
        }
        const element = document.createElement('a')
        const file = new Blob([code], { type: "text/html" })
        element.href = URL.createObjectURL(file)
        element.download = "index.html"
        document.body.appendChild(element)
        element.click()
    }

    const togglePublish = async () => {
        try {
            const { data } = await api.get(`/api/user/publish-toggle/${projectId}`)
            toast.success(data.message)
            setProject((prev) => prev ? ({ ...prev, isPublished: !prev.isPublished }) : null)
        } catch (error: unknown) {
            toast.error(getErrorMessage(error))
            console.log(error)
        }
    }

    // useEffect(() => {
    //     if (dummyProjects.some((item) => item.id === projectId)) {
    //         return
    //     }
    //     if (session?.user) {
    //         fetchProject()
    //     } else if (!isPending && !session?.user) {
    //         navigate('/')
    //         toast('Please login to view your projects')
    //     }
    // }, [fetchProject, isPending, navigate, projectId, session?.user])

    // useEffect(() => {
    //     if (project && !project.current_code) {
    //         const intervalId = setInterval(fetchProject, 10000)
    //         return () => clearInterval(intervalId)
    //     }
    // }, [fetchProject, project])

    const lastSeqRef = useRef(0)
    useEffect(() => {
        if (typeof generationRun?.lastSeq === 'number') {
            lastSeqRef.current = generationRun.lastSeq
        }
    }, [generationRun?.lastSeq])

    useEffect(() => {
        if(session?.user){
            void (async () => {
                await Promise.all([fetchProject(), fetchLatestGeneration()])
            })()
        }else if(!isPending && !session?.user){
            navigate('/');
            toast('Please login to view your projects');
        }
    },[session?.user, isPending, navigate, fetchProject, fetchLatestGeneration])

    const activeRunId = generationRun?.id
    const activeRunStatus = generationRun?.status

    useEffect(() => {
        if (!activeRunId || (activeRunStatus !== 'pending' && activeRunStatus !== 'running')) {
            return
        }

        const baseUrl = (import.meta.env.VITE_BASEURL || 'http://localhost:3000').replace(/\/$/, '')
        const streamUrl = `${baseUrl}/api/v2/generation/${activeRunId}/stream?afterSeq=${lastSeqRef.current}`
        const es = new EventSource(streamUrl, { withCredentials: true })

        const refreshRun = async () => {
            try {
                const { data } = await api.get(`/api/v2/generation/${activeRunId}`)
                if (data.run) setGenerationRun(data.run)
            } catch {
                // Ignore transient polling error
            }
        }

        es.addEventListener('run:init', (evt) => {
            try {
                const parsed = JSON.parse((evt as MessageEvent).data)
                if (parsed.run) setGenerationRun(parsed.run)
            } catch {
                // Ignore malformed event
            }
        })

        es.addEventListener('step:started', () => {
            void refreshRun()
        })

        es.addEventListener('step:completed', () => {
            void refreshRun()
        })

        es.addEventListener('step:failed', () => {
            void refreshRun()
        })

        es.addEventListener('run:completed', async () => {
            await refreshRun()
            await fetchProject()
            setIsGenerating(false)
            es.close()
        })

        es.addEventListener('run:failed', async () => {
            await refreshRun()
            setIsGenerating(false)
            es.close()
        })

        es.onerror = () => {
            es.close()
        }

        return () => {
            es.close()
        }
    }, [activeRunId, activeRunStatus, fetchProject])

    useEffect(() => {
        if (project && !project.current_code && isGenerating) {
            const intervalId = setInterval(() => {
                void fetchProject()
                void fetchLatestGeneration()
            }, 3000)
            return () => clearInterval(intervalId)
        }
    }, [project, isGenerating, fetchProject, fetchLatestGeneration])

    if (loading) {
        return (
            <>
                <div className='flex items-center justify-center h-screen'>
                    <Loader2Icon className='size-7 animate-spin text-violet-200' />
                </div>
            </>
        )
    }

    return project ? (
        <div className='flex flex-col h-screen w-full bg-gray-900 text-white'>

            {/* builder navbar */}
            <div className='flex max-sm:flex-col sm:items-center gap-4 px-4 py-2 no-scrollbar'>

                {/* left */}
                <div className='flex items-center gap-2 sm:min-w-90 text-nowrap'>
                    <img src="/favicon.svg" alt="logo" className='h-6 cursor-pointer' onClick={() => navigate('/')} />
                    <div className='max-w-64 sm:max-w-xs'>
                        <p className='text-sm text-medium capitalize truncate'>{project.name}</p>
                        <p className='text-xs text-gray-400 -mt-0.5'>Previewing last saved version</p>
                    </div>
                    <div className='sm:hidden flex-1 flex justify-end'>
                        {isMenuOpen ? (
                            <MessageSquareIcon onClick={() => setIsMenuOpen(false)} className='size-6 cursor-pointer' />
                        ) : (
                            <XIcon onClick={() => setIsMenuOpen(true)} className='size-6 cursor-pointer' />
                        )}
                    </div>
                </div>

                {/* middle */}
                <div className='hidden sm:flex'>
                    <PreviewToolbar
                        viewport={viewport}
                        onChange={setViewport}
                        effectiveScale={effectiveScale}
                    />
                </div>

                {/* right */}
                <div className='flex items-center justify-end gap-3 flex-1 text-xs sm:text-sm'>
                    <button onClick={saveProject} disabled={isSaving} className='max-sm:hidden bg-gray-800 hover:bg-gray-700 text-white px-3.5 py-1 flex items-center gap-2 rounded sm:rounded-sm transition-colors border border-gray-700'>
                        {isSaving ? <Loader2Icon className='animate-spin' size={16} /> : <SaveIcon size={16} />} Save
                    </button>
                    <Link target='_blank' to={`/preview/${projectId}`} className='flex items-center gap-2 px-4 py-1 rounded sm:rounded-sm border border-gray-700 hover:border-gray-500 transition-colors'>
                        <FullscreenIcon size={16} /> Preview
                    </Link>
                    <button onClick={downloadCode} className='bg-linear-to-br from-blue-700 to-blue-600 hover:from-blue-600 hover:to-blue-500 text-white px-3.5 py-1 flex items-center gap-2 rounded sm:rounded-sm transition-colors'>
                        <ArrowBigDownDashIcon size={16} /> Download
                    </button>
                    <button onClick={togglePublish} className='bg-linear-to-br from-indigo-700 to-indigo-600 hover:from-indigo-600 hover:to-indigo-500 text-white px-3.5 py-1 flex items-center gap-2 rounded sm:rounded-sm transition-colors'>
                        {project.isPublished ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
                        {project.isPublished ? 'Unpublish' : 'Publish'}
                    </button>
                </div>
            </div>

            <div className='flex-1 flex overflow-auto'>
                <Sidebar
                    isMenuOpen={isMenuOpen}
                    project={project}
                    setProject={(p) => setProject(p)}
                    isGenerating={isGenerating}
                    setIsGenerating={setIsGenerating}
                />
                <div className='flex-1 p-2 pl-0'>
                    <ProjectPreview
                        ref={previewRef}
                        project={project}
                        isGenerating={isGenerating}
                        viewport={viewport}
                        onScaleChange={setEffectiveScale}
                        generationRun={generationRun}
                        onRetryGeneration={handleRetryGeneration}
                        isRetryingGeneration={isRetryingGeneration}
                    />
                </div>
            </div>
        </div>
    ) : (
        <div className='flex items-center justify-center h-screen'>
            <p className='text-2xl font-medium text-gray-200'>Unable to load project</p>
        </div>
    )
}

export default Projects