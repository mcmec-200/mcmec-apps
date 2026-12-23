import { formatDateTime } from "@mcmec/lib/functions/date-fns";
import { meetingStatus } from "@mcmec/lib/functions/meeting-status";
import { DangerZoneCard } from "@mcmec/ui/blocks/danger-zone-card";
import { LifecycleButton } from "@mcmec/ui/blocks/lifecycle-button";
import { RecordDetail } from "@mcmec/ui/blocks/record-detail";
import { Badge } from "@mcmec/ui/components/badge";
import { Button } from "@mcmec/ui/components/button";
import { toastOnError } from "@mcmec/ui/lib/toast-on-error";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowLeft,
	CalendarOff,
	CalendarPlus,
	Edit,
	ExternalLink,
} from "lucide-react";
import { intents } from "@/src/lib/intents";
import { runLifecycle } from "@/src/lib/lifecycle";

const route = getRouteApi("/(app)/website-management/meetings/$meetingId");

export function MeetingPage() {
	const { meetings } = route.useRouteContext();
	const { meeting: loadedMeeting } = route.useLoaderData();
	const { meetingId } = route.useParams();
	const navigate = useNavigate();

	// Read live rather than from the loader's one-shot read, which can land on the shape
	// snapshot before the change log applies — see @mcmec/ui/hooks/use-form-seed.
	const { data: liveMeetings } = useLiveQuery((q) =>
		q
			.from({ meeting: meetings })
			.where(({ meeting }) => eq(meeting.id, meetingId)),
	);
	const meeting = liveMeetings[0] ?? loadedMeeting;
	const {
		id,
		name,
		location,
		meeting_at,
		is_cancelled,
		minutes_url,
		notice_url,
		notes,
	} = meeting;

	const links = [
		{ label: "Minutes", url: minutes_url },
		{ label: "48-Hour Notice", url: notice_url },
	].filter((link) => link.url);

	// The notes-required rule lives in the handler, so Cancel is offered unconditionally and a
	// refusal comes back as a 409 whose message is written for the person who clicked.
	//
	// No form under this, so no `isDirty` and no relabel: a detail-view lifecycle button always
	// sends exactly one intent. The page stays put afterwards — the badge below is live, so the
	// result of the click is visible where the click was.
	const status = meetingStatus({
		isCancelled: is_cancelled,
		meetingAt: new Date(meeting_at),
	});

	const cancel = is_cancelled
		? {
				icon: <CalendarPlus />,
				label: "Reinstate Meeting",
				onAct: () =>
					runLifecycle(meetings, id, {
						apply: (draft) => {
							draft.is_cancelled = false;
						},
						command: "website.uncancelMeeting",
						failure: "Failed to reinstate meeting.",
					}),
			}
		: {
				icon: <CalendarOff />,
				label: "Cancel Meeting",
				onAct: () =>
					runLifecycle(meetings, id, {
						apply: (draft) => {
							draft.is_cancelled = true;
						},
						command: "website.cancelMeeting",
						failure: "Failed to cancel meeting.",
					}),
			};

	// Delete is the one action whose placement is not free — detail page only, danger zone,
	// behind a confirm (ADR 0001). It leaves the page because the record it was showing is gone.
	const handleDelete = () => {
		const tx = meetings.delete(id, intents("website.deleteMeeting"));
		toastOnError(tx, "Failed to delete meeting.");
		navigate({ to: "/website-management/meetings" });
	};

	return (
		<RecordDetail
			actions={
				<>
					<Button asChild size="sm" variant="outline">
						<Link
							params={{ meetingId: id }}
							to="/website-management/meetings/$meetingId/edit"
						>
							<Edit />
							Edit
						</Link>
					</Button>
					<LifecycleButton
						icon={cancel.icon}
						label={cancel.label}
						onAct={cancel.onAct}
						size="sm"
					/>
				</>
			}
			backLink={
				<Button asChild size="sm" variant="outline">
					<Link search={true} to="/website-management/meetings">
						<ArrowLeft />
						Back to Meetings
					</Link>
				</Button>
			}
			badge={<Badge variant={status.variant}>{status.label}</Badge>}
			danger={
				<DangerZoneCard
					label="Delete Meeting"
					onConfirm={handleDelete}
					recordName={name}
				/>
			}
			fields={[
				{ label: "When", value: formatDateTime(meeting_at) },
				{ label: "Location", value: location },
			]}
			title={name}
		>
			{/* A cancelled meeting stays on the public meetings page carrying its notes —
			    `shapes.ts` gives `meetings` no predicate at all, so cancelling changes what
			    the page says about the meeting, never whether it appears. */}
			{notes ? <p className="text-foreground">{notes}</p> : null}
			{links.length > 0 ? (
				<div className="flex flex-wrap gap-4">
					{links.map((link) => (
						<a
							className="inline-flex items-center gap-1 text-primary text-sm hover:underline"
							href={link.url as string}
							key={link.label}
							rel="noopener noreferrer"
							target="_blank"
						>
							<ExternalLink className="h-4 w-4" />
							{link.label}
						</a>
					))}
				</div>
			) : null}
		</RecordDetail>
	);
}
