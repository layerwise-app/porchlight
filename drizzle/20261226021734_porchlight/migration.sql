CREATE TABLE `attachment` (
	`id` text PRIMARY KEY,
	`message_id` text,
	`room_id` text NOT NULL,
	`member_id` text NOT NULL,
	`key` text NOT NULL,
	`type` text NOT NULL,
	`bytes` integer NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`alt` text DEFAULT '' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `change` (
	`seq` integer PRIMARY KEY AUTOINCREMENT,
	`kind` text NOT NULL,
	`room_id` text,
	`to_id` text,
	`ref_id` text NOT NULL,
	`once` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `host_record` (
	`id` text PRIMARY KEY,
	`host_id` text NOT NULL,
	`action` text NOT NULL,
	`target_id` text,
	`detail` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `invitation` (
	`id` text PRIMARY KEY,
	`token_hash` text NOT NULL,
	`label` text DEFAULT '' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`max_uses` integer NOT NULL,
	`uses` integer DEFAULT 0 NOT NULL,
	`revoked_at` integer
);
--> statement-breakpoint
CREATE TABLE `member` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`role` text NOT NULL,
	`about` text DEFAULT '' NOT NULL,
	`joined_at` integer NOT NULL,
	`invitation_id` text,
	`paused_until` integer DEFAULT 0 NOT NULL,
	`removed_at` integer,
	`left_at` integer,
	`here_at` integer DEFAULT 0 NOT NULL,
	`here_room` text,
	`seen_at` integer DEFAULT 0 NOT NULL,
	`self_version` integer DEFAULT 0 NOT NULL,
	`mention_emails` integer DEFAULT true NOT NULL,
	`emailed_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `mention` (
	`member_id` text NOT NULL,
	`room_id` text NOT NULL,
	`seq` integer NOT NULL,
	`message_id` text NOT NULL,
	CONSTRAINT `mention_pk` PRIMARY KEY(`member_id`, `room_id`, `seq`)
);
--> statement-breakpoint
CREATE TABLE `message` (
	`id` text PRIMARY KEY,
	`room_id` text NOT NULL,
	`seq` integer NOT NULL,
	`author_id` text NOT NULL,
	`body` text NOT NULL,
	`find` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`edited_at` integer,
	`removed` text,
	`reply_to` text,
	`reply_count` integer DEFAULT 0 NOT NULL,
	`react_count` integer DEFAULT 0 NOT NULL,
	`photo_count` integer DEFAULT 0 NOT NULL,
	`has_poll` integer DEFAULT false NOT NULL,
	`names` text NOT NULL,
	`pinned_at` integer
);
--> statement-breakpoint
CREATE TABLE `mute` (
	`member_id` text NOT NULL,
	`muted_id` text NOT NULL,
	CONSTRAINT `mute_pk` PRIMARY KEY(`member_id`, `muted_id`)
);
--> statement-breakpoint
CREATE TABLE `poll` (
	`message_id` text PRIMARY KEY,
	`question` text NOT NULL,
	`options` text NOT NULL,
	`multi` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `poll_vote` (
	`message_id` text NOT NULL,
	`member_id` text NOT NULL,
	`choice` integer NOT NULL,
	CONSTRAINT `poll_vote_pk` PRIMARY KEY(`message_id`, `member_id`, `choice`)
);
--> statement-breakpoint
CREATE TABLE `reaction` (
	`message_id` text NOT NULL,
	`member_id` text NOT NULL,
	`emoji` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `reaction_pk` PRIMARY KEY(`message_id`, `emoji`, `member_id`)
);
--> statement-breakpoint
CREATE TABLE `read` (
	`member_id` text NOT NULL,
	`room_id` text NOT NULL,
	`seq` integer DEFAULT 0 NOT NULL,
	`at` integer DEFAULT 0 NOT NULL,
	`notify` text,
	CONSTRAINT `read_pk` PRIMARY KEY(`member_id`, `room_id`)
);
--> statement-breakpoint
CREATE TABLE `report` (
	`id` text PRIMARY KEY,
	`message_id` text NOT NULL,
	`reporter_id` text NOT NULL,
	`reason` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`body` text NOT NULL,
	`created_at` integer NOT NULL,
	`closed_at` integer,
	`closed_by` text
);
--> statement-breakpoint
CREATE TABLE `room` (
	`id` text PRIMARY KEY,
	`slug` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`about` text DEFAULT '' NOT NULL,
	`house` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`direct_key` text,
	`last_seq` integer DEFAULT 0 NOT NULL,
	`last_at` integer DEFAULT 0 NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`closed_at` integer
);
--> statement-breakpoint
CREATE TABLE `room_member` (
	`room_id` text NOT NULL,
	`member_id` text NOT NULL,
	`added_at` integer NOT NULL,
	CONSTRAINT `room_member_pk` PRIMARY KEY(`room_id`, `member_id`)
);
--> statement-breakpoint
CREATE TABLE `saved` (
	`member_id` text NOT NULL,
	`message_id` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `saved_pk` PRIMARY KEY(`member_id`, `message_id`)
);
--> statement-breakpoint
CREATE TABLE `tally` (
	`key` text PRIMARY KEY,
	`count` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `attachment_message_idx` ON `attachment` (`message_id`);--> statement-breakpoint
CREATE INDEX `attachment_member_idx` ON `attachment` (`member_id`,`message_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `change_once_idx` ON `change` (`once`);--> statement-breakpoint
CREATE INDEX `change_created_idx` ON `change` (`created_at`);--> statement-breakpoint
CREATE INDEX `host_record_created_idx` ON `host_record` (`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `invitation_token_idx` ON `invitation` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `member_name_key_idx` ON `member` (`name_key`);--> statement-breakpoint
CREATE INDEX `member_here_at_idx` ON `member` (`here_at`);--> statement-breakpoint
CREATE INDEX `mention_message_idx` ON `mention` (`message_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `message_room_seq_idx` ON `message` (`room_id`,`seq`);--> statement-breakpoint
CREATE INDEX `message_room_created_idx` ON `message` (`room_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `message_author_created_idx` ON `message` (`author_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `message_reply_to_idx` ON `message` (`reply_to`,`seq`);--> statement-breakpoint
CREATE INDEX `poll_vote_member_idx` ON `poll_vote` (`member_id`);--> statement-breakpoint
CREATE INDEX `reaction_member_idx` ON `reaction` (`member_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `report_once_idx` ON `report` (`message_id`,`reporter_id`);--> statement-breakpoint
CREATE INDEX `report_closed_idx` ON `report` (`closed_at`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `room_slug_idx` ON `room` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `room_direct_key_idx` ON `room` (`direct_key`);--> statement-breakpoint
CREATE INDEX `room_member_member_idx` ON `room_member` (`member_id`);--> statement-breakpoint
CREATE INDEX `tally_expires_idx` ON `tally` (`expires_at`);