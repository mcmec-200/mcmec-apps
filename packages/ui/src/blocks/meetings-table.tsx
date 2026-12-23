import { formatDateTime } from "@mcmec/lib/functions/date-fns";
import {
	emptyMeetingPeriodLabel,
	meetingPeriodCountLabel,
	meetingPeriodLabel,
} from "@mcmec/lib/functions/meeting-periods";
import { Badge } from "@mcmec/ui/components/badge";
import { Button } from "@mcmec/ui/components/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@mcmec/ui/components/select";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@mcmec/ui/components/table";
import {
	type ColumnDef,
	createSortedRowModel,
	flexRender,
	rowSortingFeature,
	type SortingState,
	sortFn_alphanumeric,
	sortFn_datetime,
	sortFn_text,
	tableFeatures,
	useTable,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import * as React from "react";
import { useState } from "react";
import {
	meetingPeriodValue,
	parseMeetingPeriodValue,
	useMeetingPeriod,
} from "../hooks/use-meeting-period";
import { type RowAction, RowActionsMenu } from "./row-actions-menu";

export type MeetingTableRowType = {
	id: string;
	name: string;
	meetingAt: Date;
	isCancelled: boolean;
	minutesUrl: string | null | undefined;
	noticeUrl: string | null | undefined;
	notes: string | null | undefined;
};

/**
 * What this table can do; v9 bundles only what is listed. `sortFns` holds the ones automatic sorting
 * picks for these columns' values, and a missing one falls back to a plain comparison.
 */
const features = tableFeatures({
	rowSortingFeature,
	sortedRowModel: createSortedRowModel(),
	sortFns: {
		alphanumeric: sortFn_alphanumeric,
		datetime: sortFn_datetime,
		text: sortFn_text,
	},
});

interface MeetingsTableProps {
	data: MeetingTableRowType[];
	linkToDetail?: boolean;
	onRowClick?: (meetingId: string) => void;
	/**
	 * Lifecycle shortcuts for a row (ADR 0001). The route builds them, because the table has no
	 * business knowing the command vocabulary — and everything offered here is also on the
	 * meeting's detail view, which is what makes the column optional rather than load-bearing.
	 * The public site renders the same table and passes none.
	 */
	rowActions?: (meeting: MeetingTableRowType) => RowAction[];
}

export function MeetingsTable({
	data,
	linkToDetail = false,
	onRowClick,
	rowActions,
}: MeetingsTableProps) {
	const [sorting, setSorting] = useState<SortingState>([
		{
			desc: false,
			id: "meetingAt",
		},
		{ desc: false, id: "name" },
	]);

	const labelId = React.useId();
	const {
		meetings: filteredData,
		period,
		periods,
		setPeriod,
	} = useMeetingPeriod(data);

	const columns: ColumnDef<typeof features, MeetingTableRowType>[] = [
		{
			accessorKey: "name",
			cell: ({ row }) => {
				const name = row.getValue("name") as string;
				if (linkToDetail && onRowClick) {
					return (
						<button
							className="text-left font-medium text-primary hover:underline"
							onClick={() => onRowClick(row.original.id)}
							type="button"
						>
							{name}
						</button>
					);
				}
				return <span className="font-medium">{name}</span>;
			},
			header: ({ column }) => {
				const sortState = column.getIsSorted();
				return (
					<Button
						className="-ml-4"
						onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
						variant="ghost"
					>
						Name
						{sortState === "asc" ? (
							<ArrowUp className="ml-2 h-4 w-4" />
						) : sortState === "desc" ? (
							<ArrowDown className="ml-2 h-4 w-4" />
						) : (
							<ArrowUpDown className="ml-2 h-4 w-4" />
						)}
					</Button>
				);
			},
		},
		{
			accessorKey: "meetingAt",
			cell: ({ row }) => {
				const date = row.getValue("meetingAt") as Date;
				return formatDateTime(date);
			},
			header: ({ column }) => {
				const sortState = column.getIsSorted();
				return (
					<Button
						className="-ml-4"
						onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
						variant="ghost"
					>
						Meeting Date & Time
						{sortState === "asc" ? (
							<ArrowUp className="ml-2 h-4 w-4" />
						) : sortState === "desc" ? (
							<ArrowDown className="ml-2 h-4 w-4" />
						) : (
							<ArrowUpDown className="ml-2 h-4 w-4" />
						)}
					</Button>
				);
			},
		},
		{
			accessorKey: "isCancelled",
			cell: ({ row }) => {
				const isCancelled = row.getValue("isCancelled") as boolean;
				const meetingAt = row.getValue("meetingAt") as Date;
				const now = new Date();
				const hasPassed = meetingAt < now;

				let status: string;
				let variant: "default" | "secondary" | "outline";

				if (isCancelled) {
					status = "Cancelled";
					variant = "secondary";
				} else if (hasPassed) {
					status = "Past";
					variant = "outline";
				} else {
					status = "Pending";
					variant = "default";
				}

				return <Badge variant={variant}>{status}</Badge>;
			},
			header: ({ column }) => {
				const sortState = column.getIsSorted();
				return (
					<Button
						className="-ml-4"
						onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
						variant="ghost"
					>
						Status
						{sortState === "asc" ? (
							<ArrowUp className="ml-2 h-4 w-4" />
						) : sortState === "desc" ? (
							<ArrowDown className="ml-2 h-4 w-4" />
						) : (
							<ArrowUpDown className="ml-2 h-4 w-4" />
						)}
					</Button>
				);
			},
		},
		{
			cell: ({ row }) => {
				const { minutesUrl, noticeUrl } = row.original;
				const links = [
					{ label: "Minutes", url: minutesUrl },
					{ label: "48-Hour Notice", url: noticeUrl },
				].filter((link) => link.url);

				if (links.length === 0) {
					return "—";
				}

				return (
					<div className="flex flex-wrap gap-2">
						{links.map((link) => (
							<a
								className="text-primary text-sm hover:underline"
								href={link.url as string}
								key={link.label}
								rel="noopener noreferrer"
								target="_blank"
							>
								{link.label}
							</a>
						))}
					</div>
				);
			},
			header: "Links",
			id: "links",
		},
		{
			accessorKey: "notes",
			cell: ({ row }) => {
				const notes = row.getValue("notes") as string | null;
				return notes ? <span className="text-sm">{notes}</span> : "—";
			},
			header: "Notes",
		},
	];

	if (rowActions) {
		columns.push({
			cell: ({ row }) => <RowActionsMenu actions={rowActions(row.original)} />,
			header: "",
			id: "actions",
		});
	}

	const table = useTable({
		columns,
		data: filteredData,
		features,
		onSortingChange: setSorting,
		state: {
			sorting,
		},
	});

	return (
		<div className="space-y-4">
			{periods.length > 0 ? (
				<div className="flex items-center justify-between px-2">
					<div className="flex items-center space-x-2">
						<p className="text-muted-foreground text-sm" id={labelId}>
							Show
						</p>
						<Select
							onValueChange={(value) =>
								setPeriod(parseMeetingPeriodValue(value))
							}
							value={meetingPeriodValue(period)}
						>
							<SelectTrigger aria-labelledby={labelId} className="h-8 w-32">
								<SelectValue />
							</SelectTrigger>
							<SelectContent side="top">
								{periods.map((option) => (
									<SelectItem key={option} value={meetingPeriodValue(option)}>
										{meetingPeriodLabel(option)}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className="font-medium text-sm">
						{meetingPeriodCountLabel(filteredData.length, period)}
					</div>
				</div>
			) : null}
			<div className="rounded-md border">
				<Table>
					<TableHeader>
						{table.getHeaderGroups().map((headerGroup) => (
							<TableRow key={headerGroup.id}>
								{headerGroup.headers.map((header) => {
									return (
										<TableHead key={header.id}>
											{header.isPlaceholder
												? null
												: flexRender(
														header.column.columnDef.header,
														header.getContext(),
													)}
										</TableHead>
									);
								})}
							</TableRow>
						))}
					</TableHeader>
					<TableBody>
						{table.getRowModel().rows?.length ? (
							table.getRowModel().rows.map((row) => (
								<TableRow key={row.id}>
									{row.getAllCells().map((cell) => (
										<TableCell key={cell.id}>
											{flexRender(
												cell.column.columnDef.cell,
												cell.getContext(),
											)}
										</TableCell>
									))}
								</TableRow>
							))
						) : (
							<TableRow>
								<TableCell
									className="h-24 text-center"
									colSpan={columns.length}
								>
									{emptyMeetingPeriodLabel(period)}
								</TableCell>
							</TableRow>
						)}
					</TableBody>
				</Table>
			</div>
		</div>
	);
}
