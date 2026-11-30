"use client";

import { useParams } from "next/navigation";
import { PageLayout } from "../../../components/page-layout";
import { ManageUsersPanel } from "../../../components/manage-users-panel";

export default function ManageUsersPage() {
  const params = useParams();
  const hname = decodeURIComponent((params?.Hname as string) ?? "");

  return (
    <PageLayout title="Manage Users">
      <div className="w-full min-w-0">
        <ManageUsersPanel hname={hname} />
      </div>
    </PageLayout>
  );
}
