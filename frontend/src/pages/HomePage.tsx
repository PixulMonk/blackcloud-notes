import { lazy, Suspense } from "react";
import { Loader } from "lucide-react";

import { useTreeUI } from "@/store/useTreeUIStore";
import { useActiveView } from "@/store/useAppStore";
import EmptyPlaceholder from "@/components/Editor/EmptyPlaceholder";

const TrashPage = lazy(() => import("./TrashPage"));
const EditorPage = lazy(() => import("./EditorPage"));
const ArchivedPage = lazy(() => import("./ArchivedPage"));
const SupportPage = lazy(() => import("./SupportPage"));

function HomePage() {
  const activeView = useActiveView();
  const { selectedFileId } = useTreeUI();

  const renderView = () => {
    // Add new views along with AppView type at app.types.ts
    switch (activeView.type) {
      case "trash":
        return <TrashPage />;
      case "archived":
        return <ArchivedPage />;
      case "editor":
        return selectedFileId ? <EditorPage /> : <EmptyPlaceholder />;
      case "empty":
        return <EmptyPlaceholder />;
      case "support":
        return <SupportPage />;
      default:
        const _exhaustive: never = activeView;
        return _exhaustive;
    }
  };

  return (
    <div className="flex flex-col w-full max-h-screen items-center p-2">
      {/* Its own boundary, so loading a page doesn't blank the whole app */}
      <Suspense
        fallback={
          <Loader className="mt-20 h-6 w-6 animate-spin text-gray-500" />
        }
      >
        {renderView()}
      </Suspense>
    </div>
  );
}

export default HomePage;
