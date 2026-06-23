import { buttonVariants } from "@repo/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@repo/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import { FolderPlus, Image, LayoutTemplate, Plus } from "lucide-react";
import { useCallback, useState } from "react";
import { openAndLoadImages } from "@/lib/image-file-utils";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { useGalleryStore } from "@/stores/use-gallery-store";

interface AddMenuProps {
  onNewProjectClick: () => void;
  onNewFolderClick?: () => void;
  /** Called with the new project id after an image is imported as a scene. */
  onImageImported?: (projectId: string) => void;
  /** Content rendered inside the trigger button (replaces default Plus icon). */
  triggerContent?: React.ReactNode;
  triggerClassName?: string;
  className?: string;
}

export function AddMenu({
  onNewProjectClick,
  onNewFolderClick,
  onImageImported,
  triggerContent,
  triggerClassName,
  className,
}: AddMenuProps) {
  const [open, setOpen] = useState(false);
  const addImageProject = useGalleryStore((s) => s.addImageProject);

  const handleAddImage = useCallback(async () => {
    sounds.click();
    setOpen(false);
    const images = await openAndLoadImages();
    let lastId: string | null = null;
    for (const { dataUrl, fileName } of images) {
      lastId = await addImageProject(dataUrl, fileName);
    }
    if (lastId) {
      onImageImported?.(lastId);
    }
  }, [addImageProject, onImageImported]);

  const handleNewProject = useCallback(() => {
    sounds.click();
    setOpen(false);
    onNewProjectClick();
  }, [onNewProjectClick]);

  const trigger = (
    <DropdownMenuTrigger
      aria-label={triggerContent ? undefined : "Add"}
      className={cn(
        triggerContent
          ? buttonVariants({ variant: "ghost", size: "default" })
          : buttonVariants({ variant: "ghost", size: "icon-sm" }),
        triggerClassName
      )}
    >
      {triggerContent ?? <Plus className="size-4" />}
    </DropdownMenuTrigger>
  );

  return (
    <div className={className}>
      <DropdownMenu onOpenChange={setOpen} open={open}>
        {triggerContent ? (
          trigger
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>{trigger}</TooltipTrigger>
            <TooltipContent>Add</TooltipContent>
          </Tooltip>
        )}
        <DropdownMenuContent align="end" className="min-w-max" side="top">
          <DropdownMenuItem onClick={handleNewProject}>
            <LayoutTemplate className="size-4" />
            New Project
          </DropdownMenuItem>
          {onNewFolderClick && (
            <DropdownMenuItem
              onClick={() => {
                sounds.click();
                setOpen(false);
                onNewFolderClick();
              }}
            >
              <FolderPlus className="size-4" />
              New Folder
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={handleAddImage}>
            <Image className="size-4" />
            Add Image
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
