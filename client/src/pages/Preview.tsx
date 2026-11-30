import ProjectPreview from "@/components/ProjectPreview";
import api from "@/configs/axios";
import { authClient } from "@/lib/auth-client";
import type { Project, Version } from "@/types";
import { Loader2Icon } from "lucide-react";
import { useEffect, useState } from "react"
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import { getErrorMessage } from "@/lib/errorUtils";

const Preview = () => {
  const {data: session, isPending} = authClient.useSession();
  const {projectId, versionId: _versionId} = useParams();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isPending) return;
    if (!session?.user) {
      return;
    }
    let active = true;
    const fetchCode = async () => {
      try{
        const {data} = await api.get(`/api/project/preview/${projectId}`);
        if (!active) return;
        setCode(data.project.current_code);
        if(_versionId){
          data.project.versions.forEach((version: Version)=>{
            if(version.id === _versionId){
              setCode(version.code);
            }
          })
        }
        setLoading(false);
      }catch(error: unknown){
        toast.error(getErrorMessage(error));
        console.error(error);
        if (active) setLoading(false);
      }
    };
    void fetchCode();
    return () => { active = false; };
  },[session?.user, isPending, projectId, _versionId])
  
  if(loading){
    return (
      <div className="flex items-center justify-center h-screen">
       <Loader2Icon className=" size-7 animate-spin text-indigo-200" />
      </div>
    )
  }

  return (
    <div className="h-screen">
      {code && <ProjectPreview project={{current_code: code} as Project}
      isGenerating={false} showEditorPanel={false}/>}
    </div>
  )
}

export default Preview